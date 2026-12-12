"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { Check, ChevronDown, Link2, Loader2, Plus, SquarePen, Wallet, X } from "lucide-react";
import Link from "next/link";
import { api, USE_MOCK } from "@/lib/api";
import { equalSplit, paymentUrl, shortAddress } from "@/lib/format";
import {
  FIAT_CURRENCIES,
  type CreateBillRequest,
  type FiatCurrency,
  type PricesResponse,
} from "@/types/bill";
import BillPreview, { friendTone, money, type PreviewShare } from "./BillPreview";
import CoinGeckoBadge from "./CoinGeckoBadge";
import { ErrorNote } from "./ui";
import styles from "./BillBuilder.module.css";

const MAX_PARTICIPANTS = 50;
const MAX_BILL_AMOUNT = 1_000_000;

type Friend = { id: number; name: string; amount: string };
type CreatedLink = {
  draft: string;
  id: string;
  url: string;
  copied: boolean;
  warning: string | null;
};

function isValidKey(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  try {
    return new PublicKey(trimmed).toBase58() === trimmed;
  } catch {
    return false;
  }
}

function isFiatAmount(value: string): boolean {
  const trimmed = value.trim();
  return (
    /^\d*(\.\d{0,2})?$/.test(trimmed) &&
    Number(trimmed) >= 0.01 &&
    Number(trimmed) <= MAX_BILL_AMOUNT
  );
}

function numericAmount(value: string): number {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function initials(name: string, fallback: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? "")
      .join("")
      .toUpperCase() || fallback
  );
}

export default function BillForm() {
  const { publicKey, wallet: connectedWallet } = useWallet();
  const { setVisible: openWalletModal } = useWalletModal();
  const nextFriendId = useRef(2);
  const [title, setTitle] = useState("");
  const [hostName, setHostName] = useState("");
  const [walletEdit, setWalletEdit] = useState<string | null>(null);
  const [currency, setCurrency] = useState<FiatCurrency>("MYR");
  const [total, setTotal] = useState("");
  const [friends, setFriends] = useState<Friend[]>([
    { id: 0, name: "", amount: "" },
    { id: 1, name: "", amount: "" },
  ]);
  const [equal, setEqual] = useState(true);
  const [includeMe, setIncludeMe] = useState(true);
  const [hostAmount, setHostAmount] = useState("");
  const [rates, setRates] = useState<PricesResponse | null>(null);
  const [rateUnavailable, setRateUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createdLink, setCreatedLink] = useState<CreatedLink | null>(null);

  useEffect(() => {
    let active = true;
    async function refreshRates() {
      try {
        const nextRates = await api.prices();
        if (active) {
          setRates(nextRates);
          setRateUnavailable(false);
        }
      } catch {
        if (active) {
          setRates(null);
          setRateUnavailable(true);
        }
      }
    }
    void refreshRates();
    const interval = setInterval(refreshRates, 60_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const connectedAddress = publicKey?.toBase58();
  const walletAddress = (walletEdit ?? connectedAddress ?? "").trim();
  const hostLabel = hostName.trim() || "You";
  const totalAmount = numericAmount(total);
  const rate = rates?.rates[currency];
  const participantCount = friends.length + Number(includeMe);
  const equalShares = equalSplit(totalAmount, participantCount);
  const friendShares = friends.map((friend, index) =>
    equal ? equalShares[index] : numericAmount(friend.amount),
  );
  const ownShare = includeMe
    ? equal
      ? equalShares[friends.length]
      : numericAmount(hostAmount)
    : 0;
  const assignedAmount = friendShares.reduce((sum, amount) => sum + amount, ownShare);
  const collectAmount =
    friendShares.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100;
  const customBalanced = Math.abs(assignedAmount - totalAmount) < 0.005;
  const draft = JSON.stringify([
    title,
    hostName,
    walletAddress,
    currency,
    total,
    friends,
    equal,
    includeMe,
    hostAmount,
  ]);
  const currentLink = createdLink?.draft === draft ? createdLink : null;

  const exampleAmounts =
    equal && !total.trim() ? equalSplit(120, participantCount) : null;
  const previewFriends: PreviewShare[] = friends.map(({ id, name }, index) => ({
    id,
    name: name.trim() || `Friend ${index + 1}`,
    amount: exampleAmounts?.[index] ?? friendShares[index],
    tone: friendTone(id),
  }));
  const previewShares = includeMe
    ? [
        {
          id: "host",
          name: hostLabel,
          amount: exampleAmounts?.[friends.length] ?? ownShare,
          tone: "sage" as const,
        },
        ...previewFriends,
      ]
    : previewFriends;

  function updateFriend(
    id: number,
    change: Partial<Pick<Friend, "name" | "amount">>,
  ) {
    setFriends((list) =>
      list.map((friend) => (friend.id === id ? { ...friend, ...change } : friend)),
    );
  }

  function chooseSplitMode(isEqual: boolean) {
    if (!isEqual && equal) {
      setFriends((list) =>
        list.map((friend, index) => ({
          ...friend,
          amount:
            friend.amount ||
            (equalShares[index] > 0 ? equalShares[index].toFixed(2) : ""),
        })),
      );
      if (includeMe && !hostAmount && ownShare > 0) {
        setHostAmount(ownShare.toFixed(2));
      }
    }
    setEqual(isEqual);
  }

  async function copyLink(link: CreatedLink) {
    try {
      await navigator.clipboard.writeText(link.url);
      setCreatedLink({ ...link, copied: true });
    } catch {
      setCreatedLink({ ...link, copied: false });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    if (currentLink) {
      await copyLink(currentLink);
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedHostName = hostName.trim();

    if (!trimmedTitle) return setError("Give your bill a name.");
    if (trimmedTitle.length > 100) {
      return setError("Bill title must be 100 characters or fewer.");
    }
    if (trimmedHostName.length > 60) {
      return setError("Your name must be 60 characters or fewer.");
    }
    if (!isValidKey(walletAddress)) {
      return setError("Connect a wallet or enter a valid Solana address.");
    }
    if (!isFiatAmount(total)) {
      return setError(
        "Enter a total from 0.01 to 1,000,000 with up to two decimal places.",
      );
    }
    if (friends.some((friend) => !friend.name.trim())) {
      return setError("Fill in every friend’s name.");
    }
    if (friends.some((friend) => friend.name.trim().length > 60)) {
      return setError("Each friend’s name must be 60 characters or fewer.");
    }
    if (
      !equal &&
      (friends.some((friend) => !isFiatAmount(friend.amount)) ||
        (includeMe && !isFiatAmount(hostAmount)))
    ) {
      return setError(
        "Enter an amount of at least 0.01 for each person, with up to two decimal places.",
      );
    }
    if (!equal && !customBalanced) {
      return setError("Custom shares must add up to the bill total.");
    }
    if (
      collectAmount <= 0 ||
      friendShares.some((amount) => amount < 0.01) ||
      (includeMe && ownShare < 0.01)
    ) {
      return setError("Increase the total so everyone’s share is at least 0.01.");
    }

    const splitMode = equal && !includeMe ? "EQUAL" : "CUSTOM";
    const input: CreateBillRequest = {
      title: trimmedTitle,
      hostName: trimmedHostName || undefined,
      hostWallet: walletAddress,
      fiatCurrency: currency,
      totalFiatAmount: collectAmount,
      splitMode,
      participants: friends.map((friend, index) =>
        splitMode === "EQUAL"
          ? { name: friend.name.trim() }
          : {
              name: friend.name.trim(),
              shareFiatAmount: Math.round(friendShares[index] * 100) / 100,
            },
      ),
    };

    setBusy(true);
    try {
      const res = await api.createBill(input);
      const id = res.bill.id;
      const url = res.shareUrl || paymentUrl(id, window.location.origin);
      const link: CreatedLink = {
        draft,
        id,
        url,
        copied: false,
        warning: res.warning,
      };
      setCreatedLink(link);
      await copyLink(link);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the bill.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.workspace}>
      <section className={styles.editor} aria-labelledby="split-title">
        <form className={styles.form} onSubmit={submit}>
          <div className={styles.intro}>
            <h1 id="split-title">Split a bill</h1>
            <p>Friends pay with the Solana tokens they hold. You receive USDC.</p>
          </div>

          <fieldset disabled={busy} className={styles.fields}>
            <div>
              <label htmlFor="bill-title">What’s the bill for?</label>
              <div className={styles.withIcon}>
                <input
                  id="bill-title"
                  placeholder="Nasi Lemak Dinner"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <SquarePen size={15} aria-hidden="true" />
              </div>
            </div>
            <div>
              <label htmlFor="host-name">Your name (optional)</label>
              <input
                id="host-name"
                placeholder="Azrul"
                maxLength={60}
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
              />
            </div>
            <div>
              {connectedAddress && walletEdit === null ? (
                <>
                  <span id="receiving-wallet-label" className={styles.fieldLabel}>
                    Receiving wallet
                  </span>
                  <div
                    className={styles.walletRow}
                    aria-labelledby="receiving-wallet-label"
                  >
                    <span className={styles.walletGlyph} aria-hidden="true">
                      <Wallet size={12} />
                    </span>
                    <span className={styles.walletName}>
                      {connectedWallet?.adapter.name ?? "Wallet"} (
                      {shortAddress(connectedAddress)})
                    </span>
                    <button
                      type="button"
                      className={styles.walletAction}
                      onClick={() => setWalletEdit(connectedAddress)}
                    >
                      Change
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <label htmlFor="receiving-wallet">Receiving wallet</label>
                  <div className={styles.walletRow}>
                    <span className={styles.walletGlyph} aria-hidden="true">
                      <Wallet size={12} />
                    </span>
                    <input
                      id="receiving-wallet"
                      className={styles.walletInput}
                      placeholder="Solana wallet address"
                      autoComplete="off"
                      spellCheck={false}
                      value={walletEdit ?? ""}
                      onChange={(e) => setWalletEdit(e.target.value)}
                    />
                    {connectedAddress ? (
                      <button
                        type="button"
                        className={styles.walletAction}
                        onClick={() => setWalletEdit(null)}
                      >
                        Use connected
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.walletAction}
                        onClick={() => {
                          setWalletEdit(null);
                          openWalletModal(true);
                        }}
                      >
                        Connect
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
            <div>
              <label htmlFor="bill-amount">Amount &amp; currency</label>
              <div className={styles.amountRow}>
                <div className={styles.currency}>
                  <select
                    aria-label="Currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as FiatCurrency)}
                  >
                    {FIAT_CURRENCIES.map((code) => (
                      <option key={code}>{code}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </div>
                <input
                  id="bill-amount"
                  inputMode="decimal"
                  placeholder="120.00"
                  value={total}
                  onChange={(e) => setTotal(e.target.value)}
                />
              </div>
              <div className={styles.estimate}>
                {rate && totalAmount > 0 ? (
                  <span>≈ {(collectAmount / rate).toFixed(2)} USDC to collect</span>
                ) : (
                  <span>
                    {rateUnavailable
                      ? "USDC estimate unavailable"
                      : "Enter an amount to see the USDC estimate"}
                  </span>
                )}
                {rate && (
                  <span className={styles.liveRate}>
                    <i aria-hidden="true" />
                    {USE_MOCK ? "Demo rate" : "Live"}
                  </span>
                )}
              </div>
            </div>

            <section
              className={styles.participants}
              aria-labelledby="participant-title"
            >
              <div className={styles.participantsHeader}>
                <h2 id="participant-title">Who’s splitting?</h2>
                <div className={styles.splitActions}>
                  <div
                    className={styles.segmented}
                    role="group"
                    aria-label="Split method"
                  >
                    <button
                      type="button"
                      aria-pressed={equal}
                      onClick={() => chooseSplitMode(true)}
                    >
                      Equal
                    </button>
                    <button
                      type="button"
                      aria-pressed={!equal}
                      onClick={() => chooseSplitMode(false)}
                    >
                      Custom
                    </button>
                  </div>
                  <button
                    type="button"
                    className={styles.include}
                    aria-pressed={includeMe}
                    onClick={() => setIncludeMe((value) => !value)}
                  >
                    <span aria-hidden="true">
                      {includeMe ? <Check size={13} /> : <Plus size={13} />}
                    </span>
                    <span>
                      {hostName.trim()
                        ? `Include me (${hostName.trim()})`
                        : "Include me"}
                    </span>
                  </button>
                </div>
              </div>

              <div className={styles.people}>
                {friends.map((friend, index) => {
                  const label = `Friend ${index + 1}`;
                  return (
                    <div key={friend.id} className={styles.person}>
                      <span
                        className={styles.avatar}
                        data-tone={friendTone(friend.id)}
                        aria-hidden="true"
                      >
                        {initials(friend.name, `F${index + 1}`)}
                      </span>
                      <input
                        aria-label={`${label} name`}
                        placeholder={label}
                        maxLength={60}
                        value={friend.name}
                        onChange={(e) =>
                          updateFriend(friend.id, { name: e.target.value })
                        }
                      />
                      <ShareValue
                        equal={equal}
                        label={label}
                        amount={friend.amount}
                        share={friendShares[index]}
                        currency={currency}
                        rate={rate}
                        onChange={(amount) => updateFriend(friend.id, { amount })}
                      />
                      <button
                        type="button"
                        className={styles.remove}
                        aria-label={`Remove ${friend.name.trim() || label}`}
                        disabled={friends.length === 1}
                        onClick={() =>
                          setFriends((list) =>
                            list.filter(({ id }) => id !== friend.id),
                          )
                        }
                      >
                        <X size={15} />
                      </button>
                    </div>
                  );
                })}
                {includeMe && (
                  <div className={styles.person}>
                    <span
                      className={styles.avatar}
                      data-tone="sage"
                      aria-hidden="true"
                    >
                      {initials(hostName, "Y")}
                    </span>
                    <div className={styles.ownName}>
                      {hostName.trim() ? `${hostLabel} (You)` : hostLabel}
                    </div>
                    <ShareValue
                      equal={equal}
                      label="Your"
                      amount={hostAmount}
                      share={ownShare}
                      currency={currency}
                      rate={rate}
                      onChange={setHostAmount}
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                className={styles.add}
                disabled={friends.length >= MAX_PARTICIPANTS}
                onClick={() => {
                  const id = nextFriendId.current++;
                  setFriends((list) => [...list, { id, name: "", amount: "" }]);
                }}
              >
                <Plus size={15} /> Add friend
              </button>
              {!equal && totalAmount > 0 && (
                <p className={styles.assigned} data-balanced={customBalanced}>
                  {money(assignedAmount, currency)} of{" "}
                  {money(totalAmount, currency)} assigned
                </p>
              )}
            </section>
          </fieldset>

          <div className={styles.submitArea}>
            {error && (
              <div role="alert">
                <ErrorNote>{error}</ErrorNote>
              </div>
            )}
            <button type="submit" disabled={busy} className={styles.primary}>
              {busy ? (
                <Loader2 size={15} className="animate-spin" />
              ) : currentLink?.copied ? (
                <Check size={15} />
              ) : (
                <Link2 size={15} />
              )}
              {busy
                ? "Creating payment link…"
                : currentLink?.copied
                  ? "Copy payment link again"
                  : currentLink
                    ? "Copy payment link"
                    : "Create & copy payment link"}
            </button>
            {currentLink && (
              <div className={styles.shareResult}>
                <p role="status">
                  {currentLink.copied
                    ? "Payment link copied."
                    : "Payment link created. Select the link below to copy it."}
                </p>
                <input
                  aria-label="Payment link"
                  readOnly
                  value={currentLink.url}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.currentTarget.select()}
                />
                <Link href={`/bill/${currentLink.id}`}>Track payments</Link>
              </div>
            )}
            {currentLink?.warning && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800">
                {currentLink.warning}
              </p>
            )}
            <footer className={styles.attribution}>
              <CoinGeckoBadge inline />
              <span aria-hidden="true">·</span>
              <span>USDC settlement on Solana</span>
            </footer>
          </div>
        </form>
      </section>
      <BillPreview
        title={title.trim() || "Nasi Lemak Dinner"}
        hostName={hostName.trim()}
        currency={currency}
        wallet={isValidKey(walletAddress) ? shortAddress(walletAddress) : ""}
        rate={rate}
        rateUnavailable={rateUnavailable}
        shares={previewShares}
        friendAmount={previewFriends[0].amount}
        example={exampleAmounts !== null}
        equal={equal}
        link={currentLink?.url}
      />
    </div>
  );
}

function ShareValue({
  equal,
  label,
  amount,
  share,
  currency,
  rate,
  onChange,
}: {
  equal: boolean;
  label: string;
  amount: string;
  share: number;
  currency: FiatCurrency;
  rate?: number;
  onChange: (value: string) => void;
}) {
  return (
    <div className={styles.shareValue}>
      {equal ? (
        <span>{money(share, currency)}</span>
      ) : (
        <input
          aria-label={`${label} share in ${currency}`}
          inputMode="decimal"
          placeholder="0.00"
          value={amount}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <small>{rate ? `≈ ${(share / rate).toFixed(2)} USDC` : "— USDC"}</small>
    </div>
  );
}
