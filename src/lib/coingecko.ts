import type { FiatCurrency } from "@/types/bill";

const COINGECKO_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
const CACHE_TTL_MS = 45_000;
const MAX_CACHE_ENTRIES = 200;
const REQUEST_TIMEOUT_MS = 8_000;
const ONCHAIN_MULTI_BATCH_SIZE = 30;

export class CoinGeckoError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 502, code = "COINGECKO_ERROR") {
    super(message);
    this.name = "CoinGeckoError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function getCachedValue<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCachedValue<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      memoryCache.delete(oldestKey);
    }
  }
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

function getCoinGeckoApiKey(): string {
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) {
    throw new CoinGeckoError(
      "Server CoinGecko API key is not configured.",
      503,
      "COINGECKO_NOT_CONFIGURED",
    );
  }
  return apiKey;
}

async function fetchCoinGeckoJson<T>(pathWithQuery: string): Promise<T> {
  const apiKey = getCoinGeckoApiKey();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${COINGECKO_PRO_BASE_URL}${pathWithQuery}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-cg-pro-api-key": apiKey,
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new CoinGeckoError(
        "CoinGecko rate limit reached. Please retry in a moment.",
        429,
        "COINGECKO_RATE_LIMITED",
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new CoinGeckoError(
        "CoinGecko API authentication failed on server.",
        502,
        "COINGECKO_AUTH_ERROR",
      );
    }

    if (!response.ok) {
      throw new CoinGeckoError(
        `CoinGecko API returned HTTP ${response.status}.`,
        502,
        "COINGECKO_UPSTREAM_ERROR",
      );
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof CoinGeckoError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new CoinGeckoError(
        "CoinGecko API request timed out.",
        504,
        "COINGECKO_TIMEOUT",
      );
    }
    throw new CoinGeckoError(
      "Failed to reach CoinGecko API.",
      502,
      "COINGECKO_NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timer);
  }
}

function parsePositiveNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function sanitizeImageUrl(url: unknown): string | null {
  if (typeof url !== "string") {
    return null;
  }
  const trimmed = url.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return null;
}

export interface UsdcFiatRatesResult {
  rates: Record<FiatCurrency, number>;
  timestamp: string;
}

interface SimplePriceApiResponse {
  "usd-coin"?: {
    myr?: number;
    usd?: number;
    eur?: number;
    sgd?: number;
  };
}

/**
 * Fetches live USDC exchange rates (fiat units per 1 USDC) for MYR, USD, EUR, and SGD.
 * Cached in-memory for 45 seconds to keep responses fast and protect API quota.
 */
export async function getUsdcFiatRates(): Promise<UsdcFiatRatesResult> {
  const cacheKey = "cg:simple:usdc:myr,usd,eur,sgd";
  const cached = getCachedValue<UsdcFiatRatesResult>(cacheKey);
  if (cached) {
    return cached;
  }

  const data = await fetchCoinGeckoJson<SimplePriceApiResponse>(
    "/simple/price?ids=usd-coin&vs_currencies=myr,usd,eur,sgd",
  );

  const usdc = data["usd-coin"];
  const myr = parsePositiveNumber(usdc?.myr);
  const usd = parsePositiveNumber(usdc?.usd);
  const eur = parsePositiveNumber(usdc?.eur);
  const sgd = parsePositiveNumber(usdc?.sgd);

  if (!myr || !usd || !eur || !sgd) {
    throw new CoinGeckoError(
      "CoinGecko returned incomplete USDC exchange rates.",
      502,
      "COINGECKO_INVALID_RATES",
    );
  }

  const result: UsdcFiatRatesResult = {
    rates: {
      MYR: myr,
      USD: usd,
      EUR: eur,
      SGD: sgd,
    },
    timestamp: new Date().toISOString(),
  };

  setCachedValue(cacheKey, result);
  return result;
}

export interface CoinGeckoOnchainToken {
  mint: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  logoUri: string | null;
  priceUsd: number | null;
  totalReserveUsd: number | null;
}

interface OnchainTokenResource {
  id: string;
  type: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
    decimals?: number;
    image_url?: string;
    price_usd?: string | number | null;
    total_reserve_in_usd?: string | number | null;
  };
  relationships?: {
    top_pools?: {
      data?: Array<{ id: string; type: string }>;
    };
  };
}

interface OnchainPoolResource {
  id: string;
  type: string;
  attributes?: {
    reserve_in_usd?: string | number | null;
  };
}

interface OnchainMultiTokensResponse {
  data?: OnchainTokenResource[];
  included?: OnchainPoolResource[];
}

/**
 * Batch-fetches Solana onchain token prices, metadata, and DEX pool liquidity
 * via CoinGecko Analyst API `/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools`.
 * Automatically chunks into batches of 30 mints and caches individual token entries for 45 seconds.
 */
export async function getSolanaOnchainTokens(
  mintAddresses: string[],
): Promise<Map<string, CoinGeckoOnchainToken>> {
  const uniqueMints = Array.from(
    new Set(mintAddresses.map((m) => m.trim()).filter(Boolean)),
  );
  const result = new Map<string, CoinGeckoOnchainToken>();
  const uncachedMints: string[] = [];

  for (const mint of uniqueMints) {
    const cached = getCachedValue<CoinGeckoOnchainToken>(`cg:sol:token:${mint}`);
    if (cached) {
      result.set(mint, cached);
    } else {
      uncachedMints.push(mint);
    }
  }

  if (uncachedMints.length === 0) {
    return result;
  }

  const batches: string[][] = [];
  for (let i = 0; i < uncachedMints.length; i += ONCHAIN_MULTI_BATCH_SIZE) {
    batches.push(uncachedMints.slice(i, i + ONCHAIN_MULTI_BATCH_SIZE));
  }

  // Fetch up to 3 CoinGecko multi-token batches concurrently to keep scans fast
  const MAX_CONCURRENT_BATCHES = 3;
  for (let i = 0; i < batches.length; i += MAX_CONCURRENT_BATCHES) {
    const chunk = batches.slice(i, i + MAX_CONCURRENT_BATCHES);
    const chunkPayloads = await Promise.all(
      chunk.map(async (batch) => {
        const encodedAddresses = batch.map(encodeURIComponent).join(",");
        const payload = await fetchCoinGeckoJson<OnchainMultiTokensResponse>(
          `/onchain/networks/solana/tokens/multi/${encodedAddresses}?include=top_pools`,
        );
        return { batch, payload };
      }),
    );

    for (const { batch, payload } of chunkPayloads) {
      const poolReserveById = new Map<string, number>();
      for (const includedItem of payload.included ?? []) {
        if (includedItem.type === "pool") {
          const reserve = parsePositiveNumber(
            includedItem.attributes?.reserve_in_usd,
          );
          if (reserve !== null) {
            poolReserveById.set(includedItem.id, reserve);
          }
        }
      }

      const foundInBatch = new Set<string>();

      for (const tokenItem of payload.data ?? []) {
        const attrs = tokenItem.attributes;
        const address = attrs?.address?.trim();
        if (!address) {
          continue;
        }

        foundInBatch.add(address);

        let totalReserveUsd = parsePositiveNumber(attrs?.total_reserve_in_usd);
        if (totalReserveUsd === null) {
          const linkedPools = tokenItem.relationships?.top_pools?.data ?? [];
          let summedPoolReserve = 0;
          for (const poolRef of linkedPools) {
            const reserve = poolReserveById.get(poolRef.id);
            if (reserve !== undefined) {
              summedPoolReserve += reserve;
            }
          }
          if (summedPoolReserve > 0) {
            totalReserveUsd = summedPoolReserve;
          }
        }

        const tokenData: CoinGeckoOnchainToken = {
          mint: address,
          symbol: attrs?.symbol?.trim() || null,
          name: attrs?.name?.trim() || null,
          decimals:
            typeof attrs?.decimals === "number" && Number.isInteger(attrs.decimals)
              ? attrs.decimals
              : null,
          logoUri: sanitizeImageUrl(attrs?.image_url),
          priceUsd: parsePositiveNumber(attrs?.price_usd),
          totalReserveUsd,
        };

        setCachedValue(`cg:sol:token:${address}`, tokenData);
        result.set(address, tokenData);
      }

      // Cache negative lookup briefly (30s) so unknown dust tokens don't hammer CoinGecko
      for (const mint of batch) {
        if (!foundInBatch.has(mint)) {
          const emptyData: CoinGeckoOnchainToken = {
            mint,
            symbol: null,
            name: null,
            decimals: null,
            logoUri: null,
            priceUsd: null,
            totalReserveUsd: null,
          };
          setCachedValue(`cg:sol:token:${mint}`, emptyData, 30_000);
          result.set(mint, emptyData);
        }
      }
    }
  }

  return result;
}
