"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { equalSplit, formatFiat } from "@/lib/format";
import {
  FIAT_CURRENCIES,
  type FiatCurrency,
  type PricesResponse,
} from "@/types/bill";
import CoinGeckoBadge from "./CoinGeckoBadge";
import { Button, Card, ErrorNote, Field, inputCls } from "./ui";

const MAX_PARTICIPANTS = 50;
const MAX_BILL_AMOUNT = 1_000_000;

function isValidKey(s: string): boolean {
  const trimmed = s.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  try {
    return new PublicKey(trimmed).toBase58() === trimmed;
  } catch {
    return false;
  }
}

function hasAtMostTwoDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

export default function BillForm() {
  const router = useRouter();
  const { publicKey } = useWallet();
  const [title, setTitle] = useState("");
  const [hostName, setHostName] = useState("");
  const [walletEdit, setWallet] = useState<string | null>(null);
  const [currency, setCurrency] = useState<FiatCurrency>("MYR");
  const [total, setTotal] = useState("");
  const [names, setNames] = useState<string[]>(["", ""]);
  const [equal, setEqual] = useState(true);
  const [custom, setCustom] = useState<string[]>(["", ""]);
  const [rates, setRates] = useState<PricesResponse | null>(null);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const wallet = walletEdit ?? publicKey?.toBase58() ?? "";

  useEffect(() => {
    let active = true;
    api
      .prices()
      .then((res) => {
        if (!active) return;
        setRates(res);
        setRatesError(null);
      })
      .catch((err) => {
        if (!active) return;
        setRates(null);
        setRatesError(
          err instanceof Error
            ? err.message
            : "Live USDC rate preview is temporarily unavailable.",
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const totalNum = Number(total);
  const validTotalNum = Number.isFinite(totalNum) && totalNum > 0 ? totalNum : 0;

  const shares = useMemo(
    () =>
      equal
        ? equalSplit(validTotalNum, names.length)
        : custom.map((c) => {
            const parsed = Number(c);
            return Number.isFinite(parsed) ? parsed : 0;
          }),
    [equal, validTotalNum, names.length, custom],
  );

  const customSumCents = shares.reduce((sum, s) => sum + Math.round(s * 100), 0);
  const totalCents = Math.round(validTotalNum * 100);
  const customSum = customSumCents / 100;
  const usdcEstimate =
    rates && validTotalNum > 0 ? validTotalNum / rates.rates[currency] : null;

  function setCount(next: string[]) {
    setNames(next);
    setCustom((c) => next.map((_, i) => c[i] ?? ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    const trimmedHostName = hostName.trim();
    const trimmedWallet = wallet.trim();

    if (!trimmedTitle) return setError("Give your bill a name.");
    if (trimmedTitle.length > 100)
      return setError("Bill title must be 100 characters or fewer.");
    if (trimmedHostName.length > 60)
      return setError("Your name must be 60 characters or fewer.");
    if (!isValidKey(trimmedWallet))
      return setError(
        "Enter a valid Solana wallet address, or connect your wallet.",
      );
    if (!Number.isFinite(totalNum) || totalNum < 0.01)
      return setError("Enter a valid total amount of at least 0.01.");
    if (totalNum > MAX_BILL_AMOUNT)
      return setError(
        `Total amount cannot exceed ${MAX_BILL_AMOUNT.toLocaleString("en-US")}.`,
      );
    if (!hasAtMostTwoDecimals(totalNum))
      return setError("Total amount can have at most 2 decimal places.");
    if (names.some((n) => !n.trim()))
      return setError("Fill in every friend's name.");
    if (names.some((n) => n.trim().length > 60))
      return setError("Each friend's name must be 60 characters or fewer.");

    if (!equal) {
      for (let i = 0; i < shares.length; i++) {
        const share = shares[i];
        if (!Number.isFinite(share) || share < 0.01) {
          return setError(
            `Enter a valid amount (at least 0.01) for ${names[i].trim()}.`,
          );
        }
        if (!hasAtMostTwoDecimals(share)) {
          return setError(
            `Amount for ${names[i].trim()} can have at most 2 decimal places.`,
          );
        }
      }
      if (customSumCents !== totalCents) {
        return setError(
          `Custom amounts add up to ${customSum.toFixed(2)}, but the total is ${validTotalNum.toFixed(2)}.`,
        );
      }
    }

    setBusy(true);
    try {
      const res = await api.createBill({
        title: trimmedTitle,
        hostName: trimmedHostName || undefined,
        hostWallet: trimmedWallet,
        fiatCurrency: currency,
        totalFiatAmount: Math.round(totalNum * 100) / 100,
        splitMode: equal ? "EQUAL" : "CUSTOM",
        participants: names.map((n, i) =>
          equal
            ? { name: n.trim() }
            : {
                name: n.trim(),
                shareFiatAmount: Math.round((shares[i] ?? 0) * 100) / 100,
              },
        ),
      });
      router.push(`/bill/${res.bill.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create the bill.",
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="py-2">
        <h1 className="text-2xl font-bold">Split a bill</h1>
        <p className="text-slate-600">
          Friends pay with whatever they hold. You get exact USDC.
        </p>
      </div>

      <Card className="space-y-4">
        <Field label="What's the bill for?">
          <input
            className={inputCls}
            placeholder="Nasi Lemak Dinner"
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Your name (optional)">
          <input
            className={inputCls}
            placeholder="Azrul"
            maxLength={60}
            value={hostName}
            onChange={(e) => setHostName(e.target.value)}
          />
        </Field>
        <Field
          label="Your Solana wallet"
          hint="This is where you'll receive USDC. Connect your wallet or paste the address."
        >
          <input
            className={`${inputCls} font-mono text-sm`}
            placeholder="Wallet address"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
          />
        </Field>
      </Card>

      <Card className="space-y-4">
        <div className="grid grid-cols-[110px_1fr] gap-3">
          <Field label="Currency">
            <select
              className={inputCls}
              value={currency}
              onChange={(e) => setCurrency(e.target.value as FiatCurrency)}
            >
              {FIAT_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Total amount">
            <input
              className={inputCls}
              inputMode="decimal"
              placeholder="120.00"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
          </Field>
        </div>

        {usdcEstimate !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
            <span>
              ≈ <b>{usdcEstimate.toFixed(2)} USDC</b> (
              {formatFiat(validTotalNum, currency)})
            </span>
            <CoinGeckoBadge />
          </div>
        )}

        {ratesError && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Live USDC rate preview unavailable: {ratesError}
          </p>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Who&apos;s splitting?</h2>
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
            {[true, false].map((v) => (
              <button
                type="button"
                key={String(v)}
                onClick={() => setEqual(v)}
                className={`rounded-md px-3 py-1 font-medium ${
                  equal === v ? "bg-white shadow-sm" : "text-slate-500"
                }`}
              >
                {v ? "Equal" : "Custom"}
              </button>
            ))}
          </div>
        </div>
        {names.map((n, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              className={inputCls}
              placeholder={`Friend ${i + 1}`}
              maxLength={60}
              value={n}
              onChange={(e) =>
                setCount(names.map((x, j) => (j === i ? e.target.value : x)))
              }
            />
            {equal ? (
              <span className="w-24 shrink-0 text-right text-sm tabular-nums text-slate-600">
                {formatFiat(shares[i] ?? 0, currency)}
              </span>
            ) : (
              <input
                className={`${inputCls} w-28 shrink-0`}
                inputMode="decimal"
                placeholder="0.00"
                value={custom[i] ?? ""}
                onChange={(e) =>
                  setCustom(
                    custom.map((x, j) => (j === i ? e.target.value : x)),
                  )
                }
              />
            )}
            <button
              type="button"
              aria-label="Remove"
              disabled={names.length <= 1}
              onClick={() => {
                setCount(names.filter((_, j) => j !== i));
                setCustom(custom.filter((_, j) => j !== i));
              }}
              className="p-2 text-slate-400 hover:text-red-500 disabled:opacity-30"
            >
              <X size={18} />
            </button>
          </div>
        ))}
        {names.length < MAX_PARTICIPANTS && (
          <button
            type="button"
            onClick={() => setCount([...names, ""])}
            className="flex items-center gap-1 text-sm font-medium text-indigo-600"
          >
            <Plus size={16} /> Add friend
          </button>
        )}
        {!equal && validTotalNum > 0 && (
          <p
            className={`text-sm ${
              customSumCents !== totalCents
                ? "text-red-600"
                : "text-emerald-600"
            }`}
          >
            {customSum.toFixed(2)} of {validTotalNum.toFixed(2)} {currency}{" "}
            assigned
          </p>
        )}
      </Card>

      {error && <ErrorNote>{error}</ErrorNote>}
      <Button type="submit" loading={busy} className="w-full">
        Create split bill
      </Button>
    </form>
  );
}
