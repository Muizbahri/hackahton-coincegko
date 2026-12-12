import { QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { FiatCurrency } from "@/types/bill";
import { USE_MOCK } from "@/lib/api";
import Brand from "./Brand";
import styles from "./BillBuilder.module.css";

const friendTones = ["peach", "blue", "lilac", "sand"] as const;

export function friendTone(id: number) {
  return friendTones[id % friendTones.length];
}

export type PreviewShare = {
  id: string | number;
  name: string;
  amount: number;
  tone: (typeof friendTones)[number] | "sage";
};

export function money(amount: number, currency: FiatCurrency) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "code" }).format(amount);
}

type Props = {
  title: string;
  hostName: string;
  currency: FiatCurrency;
  wallet: string;
  rate?: number;
  rateUnavailable: boolean;
  shares: PreviewShare[];
  friendAmount: number;
  example: boolean;
  equal: boolean;
  link?: string;
};

export default function BillPreview({ title, hostName, currency, wallet, rate, rateUnavailable, shares, friendAmount, example, equal, link }: Props) {
  const shareTotal = shares.reduce((sum, share) => sum + share.amount, 0);

  return (
    <aside className={styles.preview} aria-labelledby="preview-title">
      <div className={styles.previewIntro}>
        <h2 id="preview-title"><i aria-hidden="true" /> Live preview</h2>
        <p>{example ? "Example of what your friends will see" : "What friends see when they open your link"}</p>
      </div>

      <div className={styles.phone}>
        <div className={styles.phoneScreen}>
          <div className={styles.phoneHeader}><Brand /></div>
          <div className={styles.phoneBody}>
            <h3>{title}</h3>
            <p className={styles.request}>{hostName ? `Request from ${hostName} · ` : ""}Settling in USDC</p>

            <div className={styles.previewAmount}>
              <p>{money(friendAmount, currency)}</p>
              <span>{rate ? `≈ ${(friendAmount / rate).toFixed(2)} USDC` : "— USDC"}</span>
            </div>

            <div>
              <div className={styles.shareBar} aria-hidden="true">
                {shares.map((share) => (share.amount > 0 || !shareTotal) && (
                  <span key={share.id} data-tone={share.tone} style={{ flexGrow: shareTotal ? share.amount / shareTotal : 1 }} />
                ))}
              </div>
              <ul className={styles.legend}>
                {shares.map((share) => (
                  <li key={share.id}>
                    <span title={share.name}>{share.name}</span>
                    <small>{equal ? `1/${shares.length}` : `${shareTotal ? Math.round(share.amount / shareTotal * 100) : 0}%`}</small>
                  </li>
                ))}
              </ul>
            </div>

            <p className={styles.tokens}>
              <span className={styles.solanaMark} aria-hidden="true"><i /><i /><i /></span>
              Pay with SOL, USDC, or other eligible tokens
            </p>
            {link ? (
              <a className={styles.primary} href={link} target="_blank" rel="noreferrer">Connect Wallet &amp; Pay</a>
            ) : (
              <button type="button" className={styles.previewPay} disabled>Connect Wallet &amp; Pay</button>
            )}

            <figure className={styles.qr}>
              <div>
                {link ? (
                  <a href={link} target="_blank" rel="noreferrer" aria-label="Open payment link">
                    <QRCodeSVG value={link} size={70} title="Payment link QR code" />
                  </a>
                ) : (
                  <QrCode size={49} aria-hidden="true" />
                )}
              </div>
              <figcaption>{link ? "Scan to pay" : "QR code appears after creation"}</figcaption>
            </figure>
          </div>
        </div>
      </div>

      <dl className={styles.details}>
        <div>
          <dt>{USE_MOCK ? "Demo rate" : "Live rate"}</dt>
          <dd>{rate ? `1 ${currency} ≈ ${(1 / rate).toFixed(4)} USDC` : rateUnavailable ? "Unavailable" : "Loading…"}</dd>
        </div>
        <div>
          <dt>Settlement</dt>
          <dd>{wallet ? `Direct to ${wallet}` : "To your Solana wallet"}</dd>
        </div>
        <div>
          <dt>Network</dt>
          <dd>Solana</dd>
        </div>
      </dl>
    </aside>
  );
}
