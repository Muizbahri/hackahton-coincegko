"use client";

import { AlertTriangle } from "lucide-react";
import { formatFiat, formatUsdc, shortAddress } from "@/lib/format";
import { useBill } from "@/lib/useBill";
import ShareCard from "@/components/ShareCard";
import ParticipantList from "@/components/ParticipantList";
import CoinGeckoBadge from "@/components/CoinGeckoBadge";
import { Card, ErrorNote } from "@/components/ui";

export default function BillView({ id }: { id: string }) {
  const { bill, error } = useBill(id, 5000);

  if (error && !bill) return <ErrorNote>{error}</ErrorNote>;
  if (!bill) return <p className="py-10 text-center text-slate-500">Loading bill…</p>;

  const paid = bill.participants.filter((p) => p.status === "PAID").length;
  const total = bill.participants.length;
  const pct = Math.round((paid / total) * 100);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{bill.title}</h1>
        <p className="text-sm text-slate-500">
          {bill.hostName ? `Hosted by ${bill.hostName} · ` : ""}Receiving to {shortAddress(bill.hostWallet)}
        </p>
      </div>

      <Card className="space-y-3">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-3xl font-bold">{formatFiat(bill.totalFiatAmount, bill.fiatCurrency)}</p>
            <p className="text-sm text-slate-500">≈ {formatUsdc(bill.totalUsdcAtomic)}</p>
          </div>
          <CoinGeckoBadge />
        </div>
        <div>
          <div className="mb-1 flex justify-between text-sm">
            <span className="font-medium">{bill.status === "SETTLED" ? "Everyone has paid 🎉" : `${paid} of ${total} paid`}</span>
            <span className="text-slate-500">{pct}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </Card>

      {!bill.hostAtaExists && (
        <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span>Your wallet doesn&apos;t have a USDC account yet. Receive a tiny amount of USDC first, or the first payment may fail.</span>
        </div>
      )}

      <ShareCard billId={bill.id} />
      <h2 className="pt-2 font-semibold">Who&apos;s paid</h2>
      <ParticipantList bill={bill} />
    </div>
  );
}
