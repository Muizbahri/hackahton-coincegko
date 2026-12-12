import type { FiatCurrency } from "@/types/bill";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const MIN_LIQUIDITY_USD = 10_000;

export function usdcFromAtomic(atomic: string | bigint): number {
  return Number(BigInt(atomic)) / 1_000_000;
}

export function formatUsdc(atomic: string | bigint): string {
  return `${usdcFromAtomic(atomic).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })} USDC`;
}

export function formatFiat(amount: string | number, currency: FiatCurrency): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(Number(amount));
}

export function formatTokenAmount(
  amount: string | number,
  maxDecimals = 6,
): string {
  const num = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(num)) return String(amount);
  return num.toLocaleString("en-US", { maximumFractionDigits: maxDecimals });
}

export function formatCompactUsd(amount: number): string {
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(0)}K`;
  return `$${amount.toFixed(0)}`;
}

export function shortAddress(addr: string, n = 4): string {
  return addr.length <= n * 2 + 1
    ? addr
    : `${addr.slice(0, n)}…${addr.slice(-n)}`;
}

export function paymentUrl(billId: string, origin: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || origin;
  return `${base.replace(/\/+$/, "")}/pay/${encodeURIComponent(billId)}`;
}

export function solscanTx(sig: string): string {
  return `https://solscan.io/tx/${encodeURIComponent(sig)}`;
}

/** Split a total into n shares in cents, distributing leftover cents to the first shares. */
export function equalSplit(total: number, n: number): number[] {
  if (n <= 0) return [];
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / n);
  const rem = cents - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < rem ? 1 : 0)) / 100);
}
