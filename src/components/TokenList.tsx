"use client";

import { AlertTriangle, Check } from "lucide-react";
import type { EligibleToken, IneligibleReason } from "@/lib/types";
import CoinGeckoBadge from "./CoinGeckoBadge";
import { Card } from "./ui";

const REASONS: Record<IneligibleReason, string> = {
  LOW_LIQUIDITY: "Too little trading volume – you could lose money swapping this",
  INSUFFICIENT_BALANCE: "Not enough to cover your share",
  NO_PRICE: "No reliable price available",
};

export default function TokenList({
  tokens, selected, onSelect,
}: { tokens: EligibleToken[]; selected: string | null; onSelect: (mint: string) => void }) {
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Pay with</h2>
        <CoinGeckoBadge />
      </div>
      {tokens.length === 0 && <p className="text-sm text-slate-500">No tokens found in this wallet.</p>}
      {tokens.map((t) => {
        const active = selected === t.mint;
        return (
          <button key={t.mint} type="button" disabled={!t.eligible} onClick={() => onSelect(t.mint)}
            className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
              active ? "border-indigo-500 bg-indigo-50" : "border-slate-200"
            } ${t.eligible ? "hover:border-indigo-300" : "cursor-not-allowed opacity-60"}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">
              {t.symbol.slice(0, 4)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{t.symbol}</span>
              <span className="block truncate text-sm text-slate-500">
                {t.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })}
                {t.valueUsd !== null && ` · ≈ $${t.valueUsd.toFixed(2)}`}
              </span>
              {t.reason && (
                <span className="mt-0.5 flex items-start gap-1 text-xs text-amber-700">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {REASONS[t.reason]}
                </span>
              )}
            </span>
            {active && <Check className="text-indigo-600" size={20} />}
          </button>
        );
      })}
    </Card>
  );
}
