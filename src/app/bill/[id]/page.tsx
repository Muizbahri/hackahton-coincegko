import { Suspense } from "react";
import BillView from "@/components/BillView";

async function Inner({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BillView id={id} />;
}

export default function BillPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-slate-500">Loading…</p>}>
      <Inner params={params} />
    </Suspense>
  );
}
