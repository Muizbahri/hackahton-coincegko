import { Suspense } from "react";
import PayView from "@/components/PayView";

async function Inner({ params }: { params: Promise<{ billId: string }> }) {
  const { billId } = await params;
  return <PayView billId={billId} />;
}

export default function PayPage({ params }: { params: Promise<{ billId: string }> }) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-slate-500">Loading…</p>}>
      <Inner params={params} />
    </Suspense>
  );
}
