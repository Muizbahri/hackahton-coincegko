import { Suspense } from "react";
import PayView from "@/components/PayView";
import CoinGeckoBadge from "@/components/CoinGeckoBadge";

async function Inner({ params }: { params: Promise<{ billId: string }> }) {
  const { billId } = await params;
  return <PayView billId={billId} />;
}

export default function PayPage({ params }: { params: Promise<{ billId: string }> }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6">
      <Suspense fallback={<p className="py-10 text-center text-slate-500">Loading…</p>}>
        <Inner params={params} />
      </Suspense>
      <footer className="mt-6 border-t border-slate-200 pt-6 text-center"><CoinGeckoBadge /></footer>
    </div>
  );
}
