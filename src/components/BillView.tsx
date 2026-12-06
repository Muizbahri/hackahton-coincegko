"use client";

import { AlertTriangle } from "lucide-react";
import { formatFiat, formatUsdc, shortAddress } from "@/lib/format";
import { useBill } from "@/lib/useBill";
import ShareCard from "@/components/ShareCard";
import ParticipantList from "@/components/ParticipantList";
import CoinGeckoBadge from "@/components/CoinGeckoBadge";
import { Card, ErrorNote } from "@/components/ui";

export default function BillView({ id }: { id: string }) {
  const { bill, ataCheckUnavailable, error } = useBill(id, 5000);

  if (error && !bill) return <ErrorNote>{error}</ErrorNote>;
  if (!bill)
    return <p className="py-10 text-center text-slate-500">Loading bill…</p>;

  const paid = bill.paidCount;
  const total = bill.totalParticipants;
  const pct = total > 0 ? Math.round((paid / total) * 100) : 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{bill.title}</h1>
        <p className="text-sm text-slate-500">
          {bill.hostName ? `Hosted by ${bill.hostName} · ` : ""}
          Receiving to {shortAddress(bill.hostWallet)}
        </p>
      </div>

      <Card className="space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-3xl font-bold">
              {formatFiat(bill.totalFiatAmount, bill.fiatCurrency)}
            </p>
            <p className="text-sm text-slate-500">
              ≈ {formatUsdc(bill.totalUsdcAtomic)} · 1 USDC ={" "}
              {bill.exchangeRate.toFixed(2)} {bill.fiatCurrency}
            </p>
          </div>
          <CoinGeckoBadge />
        </div>
        <div>
          <div className="mb-1 flex justify-between text-sm">
            <span className="font-medium">
              {bill.isFullyPaid
                ? "Everyone has paid 🎉"
                : `${paid} of ${total} paid`}
            </span>
            <span className="text-slate-500">{pct}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </Card>

      {ataCheckUnavailable ? (
        <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span>
            Could not verify the Host&apos;s USDC token account on Solana RPC
            right now. Make sure the Host wallet has an initialized USDC account
            before friends pay with non-USDC tokens.
          </span>
        </div>
      ) : (
        !bill.hostUsdcAtaExists && (
          <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <span>
              Host wallet doesn&apos;t have a USDC account yet. Direct USDC
              payments will create it automatically, while paying with other
              tokens (SOL/SPL swaps) requires the Host to initialize USDC first.
            </span>
          </div>
        )
      )}

      <ShareCard billId={bill.id} shareUrl={bill.shareUrl} />
      <h2 className="pt-2 font-semibold">Who&apos;s paid</h2>
      <ParticipantList bill={bill} />
    </div>
  );
}
