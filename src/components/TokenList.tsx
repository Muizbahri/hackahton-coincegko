"use client";

import { useState } from "react";
import { AlertTriangle, Check, RefreshCw } from "lucide-react";
import { formatCompactUsd, formatTokenAmount } from "@/lib/format";
import type { WalletToken } from "@/types/bill";
import CoinGeckoBadge from "./CoinGeckoBadge";
import { Card } from "./ui";

function TokenAvatar({ token }: { token: WalletToken }) {
  const [imgError, setImgError] = useState(false);

  if (token.logoUri && !imgError) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={token.logoUri}
        alt={token.symbol}
        onError={() => setImgError(true)}
        className="h-10 w-10 shrink-0 rounded-full border border-slate-200 bg-white object-cover"
      />
    );
  }

  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">
      {token.symbol.slice(0, 4)}
    </span>
  );
}

export default function TokenList({
  tokens,
  selected,
  onSelect,
  onRescan,
}: {
  tokens: WalletToken[];
  selected: string | null;
  onSelect: (mint: string) => void;
  onRescan?: () => void;
}) {
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">Pay with</h2>
          {onRescan && (
            <button
              type="button"
              onClick={onRescan}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-indigo-600"
              title="Refresh wallet balances"
            >
              <RefreshCw size={12} /> Refresh
            </button>
          )}
        </div>
        <CoinGeckoBadge />
      </div>

      {tokens.length === 0 && (
        <p className="text-sm text-slate-500">
          No SOL or SPL tokens found in this wallet.
        </p>
      )}

      {tokens.map((t) => {
        const active = selected === t.mint;
        return (
          <button
            key={t.mint}
            type="button"
            disabled={!t.isEligible}
            onClick={() => onSelect(t.mint)}
            className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
              active ? "border-indigo-500 bg-indigo-50" : "border-slate-200"
            } ${
              t.isEligible
                ? "hover:border-indigo-300"
                : "cursor-not-allowed opacity-60"
            }`}
          >
            <TokenAvatar token={t} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate font-medium">{t.symbol}</span>
                {t.isUsdc ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    Direct
                  </span>
                ) : t.totalReserveUsd !== null ? (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    Pool {formatCompactUsd(t.totalReserveUsd)}
                  </span>
                ) : null}
              </span>
              <span className="block truncate text-sm text-slate-500">
                {formatTokenAmount(t.balance, 4)}
                {t.balanceUsd !== null && ` · ≈ $${t.balanceUsd.toFixed(2)}`}
                {t.isEligible && t.estimatedInputAmount !== null && !t.isUsdc
                  ? ` · Est. ~${formatTokenAmount(t.estimatedInputAmount, 4)} ${t.symbol}`
                  : ""}
              </span>
              {t.ineligibleReason && (
                <span className="mt-0.5 flex items-start gap-1 text-xs text-amber-700">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />{" "}
                  {t.ineligibleReason}
                </span>
              )}
            </span>
            {active && <Check className="shrink-0 text-indigo-600" size={20} />}
          </button>
        );
      })}
    </Card>
  );
}
