"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { api, USE_MOCK } from "@/lib/api";
import { mock } from "@/lib/mock";
import { USDC_MINT, formatFiat, formatUsdc, solscanTx } from "@/lib/format";
import { buildDirectUsdcTx, decodeSwapTx, friendlyError } from "@/lib/pay";
import type { JupiterQuote, Participant } from "@/lib/types";
import { useBill } from "@/lib/useBill";
import { useWalletTokens } from "@/lib/useWalletTokens";
import ParticipantList from "@/components/ParticipantList";
import TokenList from "@/components/TokenList";
import CoinGeckoBadge from "@/components/CoinGeckoBadge";
import WalletConnectPrompt from "@/components/WalletConnectPrompt";
import { Button, Card, ErrorNote } from "@/components/ui";

export default function PayView({ billId }: { billId: string }) {
  const { bill, error, setBill } = useBill(billId);
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();

  const [meId, setMeId] = useState<string | null>(null);
  const [mint, setMint] = useState<string | null>(null);
  const [quote, setQuote] = useState<JupiterQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [done, setDone] = useState<Participant | null>(null);

  const { tokens, loading: scanning, error: scanError } = useWalletTokens(billId, meId);

  // Remember which participant I am on this device.
  useEffect(() => {
    const saved = localStorage.getItem(`splitchain.me.${billId}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setMeId(saved);
  }, [billId]);

  // Fetch an exact-out quote whenever a non-USDC token is picked.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuote(null); setPayError(null);
    if (!mint || !meId || mint === USDC_MINT) return;
    let live = true;
    setQuoting(true);
    api.quote(billId, meId, mint).then((q) => live && setQuote(q))
      .catch((e) => live && setPayError(friendlyError(e)))
      .finally(() => live && setQuoting(false));
    return () => { live = false; };
  }, [mint, meId, billId]);

  if (error && !bill) return <ErrorNote>{error}</ErrorNote>;
  if (!bill) return <p className="py-10 text-center text-slate-500">Loading bill…</p>;

  const me = bill.participants.find((p) => p.id === meId) ?? null;
  const token = tokens.find((t) => t.mint === mint) ?? null;

  function pick(id: string) {
    localStorage.setItem(`splitchain.me.${billId}`, id);
    setMeId(id); setMint(null);
  }

  async function pay() {
    if (!bill || !me || !token || !publicKey) return;
    setPaying(true); setPayError(null);
    try {
      const isUsdc = token.mint === USDC_MINT;
      let signature: string;
      let paidAmount: string;
      if (USE_MOCK) {
        signature = await mock.fakeSign();
        paidAmount = isUsdc ? String(Number(me.shareUsdcAtomic) / 1e6) : String(quote?.inAmountUi ?? "");
      } else if (isUsdc) {
        const tx = buildDirectUsdcTx(publicKey, bill.hostWallet, me.shareUsdcAtomic);
        signature = await sendTransaction(tx, connection);
        paidAmount = String(Number(me.shareUsdcAtomic) / 1e6);
      } else {
        const b64 = await api.swapTx(bill.id, me.id, token.mint, publicKey.toBase58());
        signature = await sendTransaction(decodeSwapTx(b64), connection);
        paidAmount = String(quote?.inAmountUi ?? "");
      }
      if (!USE_MOCK) {
        const latest = await connection.getLatestBlockhash();
        await connection.confirmTransaction({ signature, ...latest }, "confirmed");
      }
      const res = await api.verify(bill.id, {
        participantId: me.id, txSignature: signature, payerWallet: publicKey.toBase58(),
        paidTokenMint: token.mint, paidTokenSymbol: token.symbol, paidTokenAmount: paidAmount,
        paymentMethod: isUsdc ? "DIRECT_USDC" : "JUPITER_EXACT_OUT",
      });
      setDone(res.participant);
      setBill({ ...bill, status: res.billStatus, participants: bill.participants.map((p) => (p.id === me.id ? res.participant : p)) });
    } catch (e) {
      setPayError(friendlyError(e));
    } finally {
      setPaying(false);
    }
  }

  // ---- Success / receipt ----
  const receipt = done ?? (me?.status === "PAID" ? me : null);
  if (me && receipt?.payment) {
    return (
      <Card className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto text-emerald-500" size={56} />
        <div>
          <h1 className="text-2xl font-bold">Payment received!</h1>
          <p className="text-slate-600">{bill.hostName ?? "The host"} got exactly {formatUsdc(me.shareUsdcAtomic)}.</p>
        </div>
        <dl className="space-y-2 rounded-xl bg-slate-50 p-4 text-left text-sm">
          <Row k="Bill" v={bill.title} />
          <Row k="Your share" v={formatFiat(me.shareFiatAmount, bill.fiatCurrency)} />
          <Row k="Paid with" v={[receipt.payment.paidTokenAmount, receipt.payment.paidTokenSymbol].filter(Boolean).join(" ")} />
        </dl>
        {!USE_MOCK && (
          <a href={solscanTx(receipt.payment.txSignature)} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1 font-medium text-indigo-600">
            View on Solscan <ExternalLink size={14} />
          </a>
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{bill.title}</h1>
        <p className="text-sm text-slate-500">{bill.hostName ? `${bill.hostName} is collecting this bill` : "Split bill"}</p>
      </div>

      {!me ? (
        <>
          <p className="font-medium">Which one are you?</p>
          <ParticipantList bill={bill} onPick={pick} />
        </>
      ) : (
        <>
          <Card className="space-y-1 text-center">
            <p className="text-sm text-slate-500">Your share, {me.name}</p>
            <p className="text-4xl font-bold">{formatFiat(me.shareFiatAmount, bill.fiatCurrency)}</p>
            <p className="text-slate-600">≈ {formatUsdc(me.shareUsdcAtomic)}</p>
            <CoinGeckoBadge className="mt-2" />
            <button onClick={() => { localStorage.removeItem(`splitchain.me.${billId}`); setMeId(null); setMint(null); }}
              className="block w-full pt-1 text-xs text-slate-400 underline">Not {me.name}?</button>
          </Card>

          {!publicKey ? (
            <WalletConnectPrompt />
          ) : scanning ? (
            <p className="py-6 text-center text-slate-500">Checking your wallet…</p>
          ) : scanError ? (
            <ErrorNote>{scanError}</ErrorNote>
          ) : (
            <TokenList tokens={tokens} selected={mint} onSelect={setMint} />
          )}

          {token && token.mint !== USDC_MINT && (
            <Card className="text-sm">
              {quoting && <p className="text-slate-500">Getting the best price…</p>}
              {quote && (
                <p>
                  You&apos;ll pay about <b>{quote.inAmountUi.toLocaleString("en-US", { maximumFractionDigits: 6 })} {token.symbol}</b>
                  {" "}(up to {(quote.slippageBps / 100).toFixed(1)}% more if prices move). {bill.hostName ?? "The host"} receives exactly {formatUsdc(quote.outUsdcAtomic)}.
                </p>
              )}
            </Card>
          )}

          {payError && <ErrorNote>{payError}</ErrorNote>}
          <Button className="w-full" loading={paying} onClick={pay}
            disabled={!publicKey || !token || (token.mint !== USDC_MINT && !quote)}>
            {paying ? "Processing payment…" : "Pay now"}
          </Button>
        </>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>;
}
