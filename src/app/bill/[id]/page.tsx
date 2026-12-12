import { Suspense } from "react";
import BillView from "@/components/BillView";
import CoinGeckoBadge from "@/components/CoinGeckoBadge";

async function Inner({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BillView id={id} />;
}

export default function BillPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6">
      <Suspense fallback={<p className="py-10 text-center text-slate-500">Loading…</p>}>
        <Inner params={params} />
      </Suspense>
      <footer className="mt-6 border-t border-slate-200 pt-6 text-center"><CoinGeckoBadge /></footer>
    </div>
  );
}
