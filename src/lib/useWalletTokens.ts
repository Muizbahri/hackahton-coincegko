"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { api } from "@/lib/api";
import { MIN_LIQUIDITY_USD } from "@/lib/format";
import type { WalletToken } from "@/types/bill";

interface ScanResult {
  key: string | null;
  tokens: WalletToken[];
  minLiquidityUsd: number;
  slippageBufferPercent: number;
  error: string | null;
}

const EMPTY_RESULT: ScanResult = {
  key: null,
  tokens: [],
  minLiquidityUsd: MIN_LIQUIDITY_USD,
  slippageBufferPercent: 1.5,
  error: null,
};

/**
 * Queries the backend POST /api/wallet-tokens route for the connected wallet's
 * native SOL + SPL balances enriched with live CoinGecko onchain prices and DEX liquidity.
 */
export function useWalletTokens(requiredUsdcAmount: number | null) {
  const { publicKey } = useWallet();
  const walletAddress = publicKey?.toBase58() ?? null;

  const [rescanCount, setRescanCount] = useState(0);
  const [result, setResult] = useState<ScanResult>(EMPTY_RESULT);

  const scanKey =
    walletAddress && requiredUsdcAmount !== null && requiredUsdcAmount > 0
      ? `${walletAddress}:${requiredUsdcAmount}:${rescanCount}`
      : null;

  useEffect(() => {
    if (!scanKey || !walletAddress || requiredUsdcAmount === null) {
      return;
    }

    let cancelled = false;

    api
      .walletTokens({ walletAddress, requiredUsdcAmount })
      .then((res) => {
        if (cancelled) return;
        setResult({
          key: scanKey,
          tokens: res.tokens,
          minLiquidityUsd: res.minLiquidityUsd,
          slippageBufferPercent: res.slippageBufferPercent,
          error: null,
        });
      })
      .catch((e) => {
        if (cancelled) return;
        setResult({
          key: scanKey,
          tokens: [],
          minLiquidityUsd: MIN_LIQUIDITY_USD,
          slippageBufferPercent: 1.5,
          error:
            e instanceof Error
              ? e.message
              : "Could not scan your wallet tokens. Please try again.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [scanKey, walletAddress, requiredUsdcAmount]);

  const rescan = useCallback(() => {
    setRescanCount((n) => n + 1);
  }, []);

  const isCurrent = scanKey !== null && result.key === scanKey;

  return {
    tokens: isCurrent ? result.tokens : [],
    minLiquidityUsd: isCurrent ? result.minLiquidityUsd : MIN_LIQUIDITY_USD,
    slippageBufferPercent: isCurrent ? result.slippageBufferPercent : 1.5,
    loading: scanKey !== null && !isCurrent,
    error: isCurrent ? result.error : null,
    rescan,
  };
}
