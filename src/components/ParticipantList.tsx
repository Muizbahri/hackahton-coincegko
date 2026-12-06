"use client";

import { ExternalLink } from "lucide-react";
import { formatFiat, formatUsdc, solscanTx } from "@/lib/format";
import type { Bill } from "@/lib/types";
import { Card, StatusPill } from "./ui";

export default function ParticipantList({ bill, onPick }: { bill: Bill; onPick?: (id: string) => void }) {
  return (
    <Card className="divide-y divide-slate-100 !p-0">
      {bill.participants.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
          <div className="min-w-0">
            <p className="truncate font-medium">{p.name}</p>
            <p className="text-sm text-slate-500">
              {formatFiat(p.shareFiatAmount, bill.fiatCurrency)} · {formatUsdc(p.shareUsdcAtomic)}
            </p>
            {p.payment && (
              <a href={solscanTx(p.payment.txSignature)} target="_blank" rel="noopener noreferrer"
                className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-600">
                Paid with {p.payment.paidTokenSymbol} · View receipt <ExternalLink size={12} />
              </a>
            )}
          </div>
          {onPick && p.status === "PENDING" ? (
            <button onClick={() => onPick(p.id)}
              className="rounded-lg border border-indigo-200 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
              This is me
            </button>
          ) : (
            <StatusPill status={p.status} />
          )}
        </div>
      ))}
    </Card>
  );
}
