"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { AlertTriangle, CheckCircle2, ExternalLink } from "lucide-react";
import { api, USE_MOCK } from "@/lib/api";
import { mock } from "@/lib/mock";
import {
  USDC_MINT,
  formatFiat,
  formatTokenAmount,
  formatUsdc,
  solscanTx,
} from "@/lib/format";
import { deserializeVersionedTx, friendlyError } from "@/lib/pay";
import type { Participant, PayQuoteResponse } from "@/types/bill";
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
  const [quote, setQuote] = useState<PayQuoteResponse | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [done, setDone] = useState<Participant | null>(null);
  const [sessionPaidAmount, setSessionPaidAmount] = useState<string | null>(
    null,
  );

  // Restore saved participant selection on this device
  useEffect(() => {
    const saved = localStorage.getItem(`splitchain.me.${billId}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setMeId(saved);
  }, [billId]);

  const me = bill?.participants.find((p) => p.id === meId) ?? null;
  const requiredUsdcForScan =
    me && me.status === "UNPAID" ? me.shareUsdcAmount : null;

  const {
    tokens,
    loading: scanning,
    error: scanError,
    rescan,
  } = useWalletTokens(requiredUsdcForScan);

  const token = tokens.find((t) => t.mint === mint) ?? null;
  const isSelfWallet =
    Boolean(bill && publicKey) && publicKey?.toBase58() === bill?.hostWallet;

  // Fetch a live Jupiter ExactOut quote whenever a non-USDC token is selected.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuote(null);
    setPayError(null);
    if (!mint || !me || me.status === "PAID" || mint === USDC_MINT) return;

    let live = true;
    setQuoting(true);
    api
      .payQuote({
        billId,
        participantId: me.id,
        inputTokenMint: mint,
      })
      .then((q) => {
        if (live) setQuote(q);
      })
      .catch((e) => {
        if (live) setPayError(friendlyError(e));
      })
      .finally(() => {
        if (live) setQuoting(false);
      });

    return () => {
      live = false;
    };
  }, [mint, me, billId]);

  if (error && !bill) return <ErrorNote>{error}</ErrorNote>;
  if (!bill)
    return <p className="py-10 text-center text-slate-500">Loading bill…</p>;

  function pick(id: string) {
    localStorage.setItem(`splitchain.me.${billId}`, id);
    setMeId(id);
    setMint(null);
    setQuote(null);
    setPayError(null);
  }

  async function pay() {
    if (!bill || !me || !token || !publicKey) return;
    if (publicKey.toBase58() === bill.hostWallet) {
      setPayError(
        "You are connected with the Host's wallet. Switch to a friend's wallet to pay this share.",
      );
      return;
    }

    setPaying(true);
    setPayError(null);

    try {
      const payerWallet = publicKey.toBase58();
      let signature: string;
      let spentLabel: string;

      if (USE_MOCK) {
        signature = await mock.fakeSign();
        spentLabel =
          token.mint === USDC_MINT
            ? String(me.shareUsdcAmount)
            : (quote?.estimatedInputAmount ??
              String(token.estimatedInputAmount ?? ""));
      } else {
        // 1. Ask backend to build a fresh unsigned VersionedTransaction (DIRECT_USDC or JUPITER_SWAP)
        const txData = await api.payTransaction({
          billId: bill.id,
          participantId: me.id,
          payerWallet,
          inputTokenMint: token.mint,
        });

        spentLabel = txData.estimatedInputAmount;

        // 2. Deserialize base64 -> VersionedTransaction and prompt wallet to sign & send
        const transaction = deserializeVersionedTx(txData.transactionBase64);
        signature = await sendTransaction(transaction, connection);

        // 3. Wait for Solana confirmation using the transaction's actual blockhash & expiry height
        const txBlockhash = transaction.message.recentBlockhash;
        const confirmationStrategy =
          txBlockhash &&
          typeof txData.lastValidBlockHeight === "number" &&
          Number.isFinite(txData.lastValidBlockHeight)
            ? {
                signature,
                blockhash: txBlockhash,
                lastValidBlockHeight: txData.lastValidBlockHeight,
              }
            : {
                signature,
                ...(await connection.getLatestBlockhash("confirmed")),
              };

        const confirmation = await connection.confirmTransaction(
          confirmationStrategy,
          "confirmed",
        );
        if (confirmation.value.err) {
          throw new Error(
            "The transaction failed on Solana. No share was marked paid — please try again.",
          );
        }
      }

      // 4. Verify on-chain USDC arrival on backend and mark participant PAID in PostgreSQL
      const res = await api.verifyPayment({
        billId: bill.id,
        participantId: me.id,
        txSignature: signature,
        payerWallet,
        paidTokenMint: token.mint,
        paidTokenSymbol: token.symbol,
      });

      setSessionPaidAmount(spentLabel);
      setDone(res.participant);

      const updatedParticipants = bill.participants.map((p) =>
        p.id === me.id ? res.participant : p,
      );
      const updatedPaidCount = updatedParticipants.filter(
        (p) => p.status === "PAID",
      ).length;

      setBill({
        ...bill,
        paidCount: updatedPaidCount,
        isFullyPaid: res.billFullyPaid,
        participants: updatedParticipants,
      });
    } catch (e) {
      setPayError(friendlyError(e));
    } finally {
      setPaying(false);
    }
  }

  // ---- Success / Receipt ----
  const receipt = done ?? (me?.status === "PAID" ? me : null);
  if (me && receipt && receipt.status === "PAID") {
    const receiptSolscanUrl =
      receipt.solscanUrl ??
      (receipt.txSignature ? solscanTx(receipt.txSignature) : null);

    const paidWithDisplay =
      sessionPaidAmount && receipt.paidTokenSymbol
        ? `${formatTokenAmount(sessionPaidAmount)} ${receipt.paidTokenSymbol}`
        : (receipt.paidTokenSymbol ?? "USDC");

    return (
      <Card className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto text-emerald-500" size={56} />
        <div>
          <h1 className="text-2xl font-bold">Payment received!</h1>
          <p className="text-slate-600">
            {bill.hostName ?? "The host"} got exactly{" "}
            {formatUsdc(me.shareUsdcAtomic)}.
          </p>
        </div>
        <dl className="space-y-2 rounded-xl bg-slate-50 p-4 text-left text-sm">
          <Row k="Bill" v={bill.title} />
          <Row
            k="Your share"
            v={formatFiat(me.shareFiatAmount, bill.fiatCurrency)}
          />
          <Row k="USDC settled" v={formatUsdc(me.shareUsdcAtomic)} />
          <Row k="Paid with" v={paidWithDisplay} />
        </dl>
        {!USE_MOCK && receiptSolscanUrl && (
          <a
            href={receiptSolscanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1 font-medium text-indigo-600 hover:underline"
          >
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
        <p className="text-sm text-slate-500">
          {bill.hostName
            ? `${bill.hostName} is collecting this bill`
            : "Split bill"}
        </p>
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
            <p className="text-4xl font-bold">
              {formatFiat(me.shareFiatAmount, bill.fiatCurrency)}
            </p>
            <p className="text-slate-600">
              ≈ {formatUsdc(me.shareUsdcAtomic)}
            </p>
            <CoinGeckoBadge className="mt-2" />
            <button
              type="button"
              onClick={() => {
                localStorage.removeItem(`splitchain.me.${billId}`);
                setMeId(null);
                setMint(null);
                setQuote(null);
                setPayError(null);
              }}
              className="block w-full pt-1 text-xs text-slate-400 underline"
            >
              Not {me.name}?
            </button>
          </Card>

          {isSelfWallet && (
            <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <span>
                You&apos;re connected with the Host&apos;s wallet. Switch to a
                different wallet to settle this share.
              </span>
            </div>
          )}

          {!bill.hostUsdcAtaExists && (
            <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <span>
                The Host&apos;s wallet doesn&apos;t have a USDC account yet. You
                can pay directly with USDC (which creates it automatically), or
                ask the Host to initialize USDC before swapping other tokens.
              </span>
            </div>
          )}

          {!publicKey ? (
            <WalletConnectPrompt />
          ) : scanning ? (
            <p className="py-6 text-center text-slate-500">
              Checking your wallet balances &amp; DEX liquidity…
            </p>
          ) : scanError ? (
            <div className="space-y-2">
              <ErrorNote>{scanError}</ErrorNote>
              <Button variant="secondary" onClick={rescan} className="w-full">
                Retry wallet scan
              </Button>
            </div>
          ) : (
            <TokenList
              tokens={tokens}
              selected={mint}
              onSelect={setMint}
              onRescan={rescan}
            />
          )}

          {token && token.mint !== USDC_MINT && (
            <Card className="text-sm">
              {quoting && (
                <p className="text-slate-500">
                  Getting live Jupiter ExactOut swap quote…
                </p>
              )}
              {quote && (
                <p>
                  You&apos;ll pay about{" "}
                  <b>
                    {formatTokenAmount(quote.estimatedInputAmount)}{" "}
                    {token.symbol}
                  </b>{" "}
                  (max {formatTokenAmount(quote.maxInputAmount)} {token.symbol}{" "}
                  with {(quote.slippageBps / 100).toFixed(1)}% slippage).{" "}
                  {bill.hostName ?? "The host"} receives exactly{" "}
                  <b>{formatUsdc(quote.expectedUsdcAtomic)}</b>.
                </p>
              )}
            </Card>
          )}

          {token && token.mint === USDC_MINT && (
            <Card className="text-sm text-slate-700">
              Direct transfer of{" "}
              <b>{formatUsdc(me.shareUsdcAtomic)}</b> straight to{" "}
              {bill.hostName ?? "the host"} — zero swap slippage.
            </Card>
          )}

          {payError && <ErrorNote>{payError}</ErrorNote>}

          <Button
            className="w-full"
            loading={paying}
            onClick={pay}
            disabled={
              !publicKey ||
              isSelfWallet ||
              !token ||
              quoting ||
              (token.mint !== USDC_MINT && !quote)
            }
          >
            {paying ? "Processing payment…" : "Pay now"}
          </Button>
        </>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{k}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );
}
