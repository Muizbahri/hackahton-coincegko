"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { equalSplit, formatFiat } from "@/lib/format";
import { CURRENCIES, type Currency, type RatesResponse } from "@/lib/types";
import CoinGeckoBadge from "./CoinGeckoBadge";
import { Button, Card, ErrorNote, Field, inputCls } from "./ui";

function isValidKey(s: string) {
  try { new PublicKey(s); return s.length >= 32; } catch { return false; }
}

export default function BillForm() {
  const router = useRouter();
  const { publicKey } = useWallet();
  const [title, setTitle] = useState("");
  const [hostName, setHostName] = useState("");
  const [walletEdit, setWallet] = useState<string | null>(null);
  const [currency, setCurrency] = useState<Currency>("MYR");
  const [total, setTotal] = useState("");
  const [names, setNames] = useState<string[]>(["", ""]);
  const [equal, setEqual] = useState(true);
  const [custom, setCustom] = useState<string[]>(["", ""]);
  const [rates, setRates] = useState<RatesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const wallet = walletEdit ?? publicKey?.toBase58() ?? "";
  useEffect(() => { api.rates().then(setRates).catch(() => setRates(null)); }, []);

  const totalNum = Number(total) || 0;
  const shares = useMemo(
    () => (equal ? equalSplit(totalNum, names.length) : custom.map((c) => Number(c) || 0)),
    [equal, totalNum, names.length, custom],
  );
  const customSum = shares.reduce((a, b) => a + b, 0);
  const usdcEstimate = rates && totalNum ? totalNum / rates.usdcPer[currency] : null;

  function setCount(next: string[]) {
    setNames(next);
    setCustom((c) => next.map((_, i) => c[i] ?? ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) return setError("Give your bill a name.");
    if (!isValidKey(wallet.trim())) return setError("Enter a valid Solana wallet address, or connect your wallet.");
    if (totalNum <= 0) return setError("Enter the total amount.");
    if (names.some((n) => !n.trim())) return setError("Fill in every friend's name.");
    if (!equal && Math.abs(customSum - totalNum) > 0.009)
      return setError(`Custom amounts add up to ${customSum.toFixed(2)}, but the total is ${totalNum.toFixed(2)}.`);
    setBusy(true);
    try {
      const { id } = await api.createBill({
        title: title.trim(),
        hostName: hostName.trim() || undefined,
        hostWallet: wallet.trim(),
        fiatCurrency: currency,
        totalFiatAmount: totalNum,
        participants: names.map((n, i) => ({ name: n.trim(), shareFiatAmount: shares[i] })),
      });
      router.push(`/bill/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the bill.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="py-2">
        <h1 className="text-2xl font-bold">Split a bill</h1>
        <p className="text-slate-600">Friends pay with whatever they hold. You get exact USDC.</p>
      </div>

      <Card className="space-y-4">
        <Field label="What's the bill for?">
          <input className={inputCls} placeholder="Nasi Lemak Dinner" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Your name (optional)">
          <input className={inputCls} placeholder="Azrul" value={hostName} onChange={(e) => setHostName(e.target.value)} />
        </Field>
        <Field label="Your Solana wallet" hint="This is where you'll receive USDC. Connect your wallet or paste the address.">
          <input className={`${inputCls} font-mono text-sm`} placeholder="Wallet address" value={wallet} onChange={(e) => setWallet(e.target.value)} />
        </Field>
      </Card>

      <Card className="space-y-4">
        <div className="grid grid-cols-[110px_1fr] gap-3">
          <Field label="Currency">
            <select className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Total amount">
            <input className={inputCls} inputMode="decimal" placeholder="120.00" value={total} onChange={(e) => setTotal(e.target.value)} />
          </Field>
        </div>
        {usdcEstimate !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
            <span>≈ <b>{usdcEstimate.toFixed(2)} USDC</b> ({formatFiat(totalNum, currency)})</span>
            <CoinGeckoBadge />
          </div>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Who&apos;s splitting?</h2>
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
            {[true, false].map((v) => (
              <button type="button" key={String(v)} onClick={() => setEqual(v)}
                className={`rounded-md px-3 py-1 font-medium ${equal === v ? "bg-white shadow-sm" : "text-slate-500"}`}>
                {v ? "Equal" : "Custom"}
              </button>
            ))}
          </div>
        </div>
        {names.map((n, i) => (
          <div key={i} className="flex items-center gap-2">
            <input className={inputCls} placeholder={`Friend ${i + 1}`} value={n}
              onChange={(e) => setCount(names.map((x, j) => (j === i ? e.target.value : x)))} />
            {equal ? (
              <span className="w-24 shrink-0 text-right text-sm tabular-nums text-slate-600">{formatFiat(shares[i] ?? 0, currency)}</span>
            ) : (
              <input className={`${inputCls} w-28 shrink-0`} inputMode="decimal" placeholder="0.00" value={custom[i] ?? ""}
                onChange={(e) => setCustom(custom.map((x, j) => (j === i ? e.target.value : x)))} />
            )}
            <button type="button" aria-label="Remove" disabled={names.length <= 1}
              onClick={() => { setCount(names.filter((_, j) => j !== i)); setCustom(custom.filter((_, j) => j !== i)); }}
              className="p-2 text-slate-400 hover:text-red-500 disabled:opacity-30"><X size={18} /></button>
          </div>
        ))}
        <button type="button" onClick={() => setCount([...names, ""])}
          className="flex items-center gap-1 text-sm font-medium text-indigo-600"><Plus size={16} /> Add friend</button>
        {!equal && totalNum > 0 && (
          <p className={`text-sm ${Math.abs(customSum - totalNum) > 0.009 ? "text-red-600" : "text-emerald-600"}`}>
            {customSum.toFixed(2)} of {totalNum.toFixed(2)} {currency} assigned
          </p>
        )}
      </Card>

      {error && <ErrorNote>{error}</ErrorNote>}
      <Button type="submit" loading={busy} className="w-full">Create split bill</Button>
    </form>
  );
}
