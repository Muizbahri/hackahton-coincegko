"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy } from "lucide-react";
import { paymentUrl } from "@/lib/format";
import { Button, Card } from "./ui";

export default function ShareCard({
  billId,
  shareUrl,
}: {
  billId: string;
  shareUrl?: string;
}) {
  const [url, setUrl] = useState(shareUrl ?? "");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(shareUrl || paymentUrl(billId, window.location.origin));
  }, [billId, shareUrl]);

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Card className="flex flex-col items-center gap-4 text-center">
      <p className="font-semibold">Share with your friends</p>
      <div className="rounded-xl border border-slate-200 bg-white p-3">
        {url ? (
          <QRCodeSVG value={url} size={176} />
        ) : (
          <div className="h-44 w-44" />
        )}
      </div>
      <p className="w-full break-all rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
        {url}
      </p>
      <Button variant="secondary" onClick={copy} className="w-full">
        {copied ? (
          <>
            <Check size={18} /> Copied
          </>
        ) : (
          <>
            <Copy size={18} /> Copy link
          </>
        )}
      </Button>
    </Card>
  );
}
