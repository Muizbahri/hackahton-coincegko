import { SOLANA_USDC_MINT_ADDRESS } from "@/lib/solana";

const DEFAULT_JUPITER_API_URL = "https://lite-api.jup.ag/swap/v1";
const JUPITER_TIMEOUT_MS = 10_000;
export const DEFAULT_SLIPPAGE_BPS = 50; // 0.5%

export class JupiterError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 502, code = "JUPITER_ERROR") {
    super(message);
    this.name = "JupiterError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getJupiterApiUrl(): string {
  const configured = process.env.JUPITER_API_URL?.trim();
  const base =
    configured && configured.length > 0 ? configured : DEFAULT_JUPITER_API_URL;
  return base.replace(/\/+$/, "");
}

function getJupiterHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  const apiKey = process.env.JUPITER_API_KEY?.trim();
  if (apiKey) {
    headers["x-api-key"] = apiKey;
  }
  return headers;
}

export interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct?: string;
  routePlan?: unknown[];
  [key: string]: unknown;
}

export interface JupiterSwapApiResponse {
  swapTransaction: string;
  lastValidBlockHeight?: number;
  prioritizationFeeLamports?: number;
}

async function parseJupiterErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: string;
      message?: string;
      errorCode?: string;
    };
    return body.error || body.message || body.errorCode || "";
  } catch {
    return "";
  }
}

/**
 * Fetches an ExactOut quote from Jupiter Swap API v1 where `exactOutAmountAtomic`
 * is the exact target USDC output (6-decimal integer string).
 */
export async function getJupiterExactOutQuote(params: {
  inputMint: string;
  exactOutAmountAtomic: string;
  outputMint?: string;
  slippageBps?: number;
}): Promise<JupiterQuoteResponse> {
  const baseUrl = getJupiterApiUrl();
  const outputMint = params.outputMint ?? SOLANA_USDC_MINT_ADDRESS;
  const slippageBps = params.slippageBps ?? DEFAULT_SLIPPAGE_BPS;

  const query = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint,
    amount: params.exactOutAmountAtomic,
    swapMode: "ExactOut",
    slippageBps: String(slippageBps),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), JUPITER_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}/quote?${query.toString()}`, {
      method: "GET",
      headers: getJupiterHeaders(),
      cache: "no-store",
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new JupiterError(
        "Jupiter swap API rate limit reached. Please retry in a moment.",
        429,
        "JUPITER_RATE_LIMITED",
      );
    }

    if (!response.ok) {
      const upstreamMsg = await parseJupiterErrorMessage(response);
      if (response.status === 400 || /no.*route|could not find/i.test(upstreamMsg)) {
        throw new JupiterError(
          "No Jupiter ExactOut swap route is available for this token right now. Please choose another liquid token or USDC.",
          400,
          "JUPITER_NO_ROUTE",
        );
      }
      throw new JupiterError(
        `Jupiter quote API failed (HTTP ${response.status}).`,
        502,
        "JUPITER_QUOTE_FAILED",
      );
    }

    const quote = (await response.json()) as JupiterQuoteResponse;

    if (
      !quote ||
      typeof quote.inAmount !== "string" ||
      typeof quote.outAmount !== "string" ||
      typeof quote.otherAmountThreshold !== "string"
    ) {
      throw new JupiterError(
        "Jupiter returned an invalid quote payload.",
        502,
        "JUPITER_INVALID_QUOTE",
      );
    }

    if (BigInt(quote.outAmount) < BigInt(params.exactOutAmountAtomic)) {
      throw new JupiterError(
        "Jupiter quote output is smaller than the required USDC amount.",
        502,
        "JUPITER_INSUFFICIENT_OUTPUT",
      );
    }

    return quote;
  } catch (error) {
    if (error instanceof JupiterError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new JupiterError(
        "Jupiter quote request timed out. Please try again.",
        504,
        "JUPITER_TIMEOUT",
      );
    }
    throw new JupiterError(
      "Could not reach Jupiter quote API.",
      502,
      "JUPITER_NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Requests a serialized base64 unsigned VersionedTransaction from Jupiter Swap API v1
 * that delivers swapped USDC directly into `destinationTokenAccount` (the Host's USDC ATA).
 */
export async function buildJupiterSwapTransaction(params: {
  quoteResponse: JupiterQuoteResponse;
  userPublicKey: string;
  destinationTokenAccount: string;
  wrapAndUnwrapSol: boolean;
}): Promise<{
  transactionBase64: string;
  lastValidBlockHeight?: number;
}> {
  const baseUrl = getJupiterApiUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), JUPITER_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}/swap`, {
      method: "POST",
      headers: {
        ...getJupiterHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quoteResponse: params.quoteResponse,
        userPublicKey: params.userPublicKey,
        destinationTokenAccount: params.destinationTokenAccount,
        wrapAndUnwrapSol: params.wrapAndUnwrapSol,
        dynamicComputeUnitLimit: true,
      }),
      cache: "no-store",
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new JupiterError(
        "Jupiter swap API rate limit reached. Please retry in a moment.",
        429,
        "JUPITER_RATE_LIMITED",
      );
    }

    if (!response.ok) {
      const upstreamMsg = await parseJupiterErrorMessage(response);
      if (response.status === 400) {
        throw new JupiterError(
          upstreamMsg
            ? `Jupiter could not build swap transaction: ${upstreamMsg}`
            : "Jupiter could not build swap transaction for this wallet and token.",
          400,
          "JUPITER_SWAP_REJECTED",
        );
      }
      throw new JupiterError(
        `Jupiter swap API failed (HTTP ${response.status}).`,
        502,
        "JUPITER_SWAP_FAILED",
      );
    }

    const data = (await response.json()) as JupiterSwapApiResponse;
    if (!data || typeof data.swapTransaction !== "string" || !data.swapTransaction) {
      throw new JupiterError(
        "Jupiter did not return a serialized swap transaction.",
        502,
        "JUPITER_INVALID_SWAP_RESPONSE",
      );
    }

    return {
      transactionBase64: data.swapTransaction,
      lastValidBlockHeight: data.lastValidBlockHeight,
    };
  } catch (error) {
    if (error instanceof JupiterError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new JupiterError(
        "Jupiter swap request timed out. Please try again.",
        504,
        "JUPITER_TIMEOUT",
      );
    }
    throw new JupiterError(
      "Could not reach Jupiter swap API.",
      502,
      "JUPITER_NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timer);
  }
}
