import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  handleRouteError,
  jsonError,
  zodErrorResponse,
} from "@/lib/api-response";
import { solanaAddressSchema } from "@/lib/bills";
import { getSolanaOnchainTokens } from "@/lib/coingecko";
import {
  fetchWalletTokenBalances,
  usdcDecimalToAtomicString,
} from "@/lib/solana";
import type {
  ApiErrorResponse,
  WalletToken,
  WalletTokensResponse,
} from "@/types/bill";

const MIN_LIQUIDITY_USD = 10_000;
const SWAP_SLIPPAGE_BUFFER_MULTIPLIER = 1.015; // 1.5% buffer for non-USDC swaps
const SLIPPAGE_BUFFER_PERCENT = 1.5;
const NATIVE_SOL_FEE_RESERVE = 0.003; // Reserve a small amount of SOL for Solana network fees
const MAX_SCANNED_TOKENS = 90; // Cap CoinGecko batch lookups (3 batches of 30) to keep scans fast on spam-heavy wallets

const walletTokensRequestSchema = z.object({
  walletAddress: solanaAddressSchema,
  requiredUsdcAmount: z
    .number()
    .finite("requiredUsdcAmount must be a valid number")
    .positive("requiredUsdcAmount must be greater than 0")
    .max(1_000_000, "requiredUsdcAmount exceeds MVP limit"),
});

function roundToDecimals(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function shortMintSymbol(mint: string): string {
  return `${mint.slice(0, 4)}...${mint.slice(-4)}`;
}

function sortWalletTokens(tokens: WalletToken[]): WalletToken[] {
  return [...tokens].sort((a, b) => {
    // 1. Eligible (liquid + enough balance) tokens always come first
    if (a.isEligible !== b.isEligible) {
      return a.isEligible ? -1 : 1;
    }

    // 2. Among eligible tokens, put direct USDC at the very top (fastest, zero slippage)
    if (a.isEligible && b.isEligible && a.isUsdc !== b.isUsdc) {
      return a.isUsdc ? -1 : 1;
    }

    // 3. Next prioritize liquid tokens over illiquid tokens
    if (a.isLiquid !== b.isLiquid) {
      return a.isLiquid ? -1 : 1;
    }

    // 4. Sort by USD balance descending (tokens without prices go last)
    const aVal = a.balanceUsd ?? -1;
    const bVal = b.balanceUsd ?? -1;
    if (aVal !== bVal) {
      return bVal - aVal;
    }

    return a.symbol.localeCompare(b.symbol);
  });
}

export async function POST(
  request: NextRequest,
): Promise<NextResponse<WalletTokensResponse | ApiErrorResponse>> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400, {
      code: "INVALID_JSON",
    });
  }

  const parsed = walletTokensRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return zodErrorResponse(parsed.error);
  }

  const { walletAddress, requiredUsdcAmount } = parsed.data;
  const requiredUsdcAtomic = BigInt(
    usdcDecimalToAtomicString(requiredUsdcAmount),
  );

  try {
    const rawBalances = await fetchWalletTokenBalances(walletAddress);

    if (rawBalances.length === 0) {
      return NextResponse.json<WalletTokensResponse>(
        {
          walletAddress,
          requiredUsdcAmount,
          minLiquidityUsd: MIN_LIQUIDITY_USD,
          slippageBufferPercent: SLIPPAGE_BUFFER_PERCENT,
          tokens: [],
          timestamp: new Date().toISOString(),
          source: "coingecko",
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    // Prioritize USDC and native SOL before capping to MAX_SCANNED_TOKENS so heavy wallets stay fast
    const prioritizedBalances = [...rawBalances]
      .sort((a, b) => {
        if (a.isUsdc !== b.isUsdc) return a.isUsdc ? -1 : 1;
        if (a.isNativeSol !== b.isNativeSol) return a.isNativeSol ? -1 : 1;
        return 0;
      })
      .slice(0, MAX_SCANNED_TOKENS);

    const onchainMap = await getSolanaOnchainTokens(
      prioritizedBalances.map((item) => item.mint),
    );

    const enriched: WalletToken[] = prioritizedBalances.map((item) => {
      const market = onchainMap.get(item.mint);

      const symbol = item.isNativeSol
        ? "SOL"
        : item.isUsdc
          ? "USDC"
          : market?.symbol || shortMintSymbol(item.mint);

      const name = item.isNativeSol
        ? "Solana"
        : item.isUsdc
          ? "USD Coin"
          : market?.name || symbol;

      const logoUri = market?.logoUri ?? null;
      const priceUsd = item.isUsdc ? (market?.priceUsd ?? 1) : (market?.priceUsd ?? null);
      const totalReserveUsd = market?.totalReserveUsd ?? null;

      const balanceUsd =
        priceUsd !== null ? roundToDecimals(item.balance * priceUsd, 4) : null;

      let estimatedInputAmount: number | null = null;
      let isLiquid = false;
      let hasEnoughBalance = false;

      if (item.isUsdc) {
        isLiquid = true;
        estimatedInputAmount = roundToDecimals(requiredUsdcAmount, 6);
        hasEnoughBalance = BigInt(item.rawBalance) >= requiredUsdcAtomic;
      } else {
        isLiquid =
          totalReserveUsd !== null && totalReserveUsd >= MIN_LIQUIDITY_USD;

        if (priceUsd !== null && priceUsd > 0) {
          const requiredWithBufferUsd =
            requiredUsdcAmount * SWAP_SLIPPAGE_BUFFER_MULTIPLIER;
          const estimatedRaw = requiredWithBufferUsd / priceUsd;
          estimatedInputAmount = roundToDecimals(
            estimatedRaw,
            Math.min(item.decimals, 6),
          );

          const spendableBalance = item.isNativeSol
            ? Math.max(0, item.balance - NATIVE_SOL_FEE_RESERVE)
            : item.balance;

          hasEnoughBalance = spendableBalance >= estimatedRaw;
        }
      }

      const isEligible = isLiquid && hasEnoughBalance;

      let ineligibleReason: string | null = null;
      if (!isEligible) {
        if (priceUsd === null) {
          ineligibleReason = "No live price data available on CoinGecko";
        } else if (!isLiquid) {
          ineligibleReason = `Low pool liquidity (under $${MIN_LIQUIDITY_USD.toLocaleString("en-US")} USD)`;
        } else if (
          item.isNativeSol &&
          estimatedInputAmount !== null &&
          item.balance >= estimatedInputAmount
        ) {
          ineligibleReason = `Keep at least ${NATIVE_SOL_FEE_RESERVE} SOL for Solana network fees`;
        } else {
          ineligibleReason = "Insufficient balance to cover your share";
        }
      }

      return {
        mint: item.mint,
        symbol,
        name,
        logoUri,
        decimals: item.decimals,
        balance: item.balance,
        rawBalance: item.rawBalance,
        priceUsd,
        balanceUsd,
        totalReserveUsd,
        estimatedInputAmount,
        isUsdc: item.isUsdc,
        isNativeSol: item.isNativeSol,
        hasEnoughBalance,
        isLiquid,
        isEligible,
        ineligibleReason,
      };
    });

    const sortedTokens = sortWalletTokens(enriched);

    return NextResponse.json<WalletTokensResponse>(
      {
        walletAddress,
        requiredUsdcAmount,
        minLiquidityUsd: MIN_LIQUIDITY_USD,
        slippageBufferPercent: SLIPPAGE_BUFFER_PERCENT,
        tokens: sortedTokens,
        timestamp: new Date().toISOString(),
        source: "coingecko",
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return handleRouteError("POST /api/wallet-tokens", error);
  }
}
