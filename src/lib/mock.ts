// In-browser mock backend (localStorage). Enabled with NEXT_PUBLIC_USE_MOCK=true.
import { MIN_LIQUIDITY_USD, SOL_MINT, USDC_MINT } from "./format";
import type {
  Bill, CreateBillInput, EligibleToken, JupiterQuote, RatesResponse,
  VerifyPaymentInput, VerifyPaymentResponse, WalletToken,
} from "./types";

const KEY = "splitchain.mock.bills";
const RATES: RatesResponse["usdcPer"] = { MYR: 4.45, USD: 1, EUR: 0.92, SGD: 1.34 };

const KNOWN: Record<string, { symbol: string; name: string; price: number; liq: number }> = {
  [SOL_MINT]: { symbol: "SOL", name: "Solana", price: 150, liq: 25_000_000 },
  [USDC_MINT]: { symbol: "USDC", name: "USD Coin", price: 1, liq: 90_000_000 },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: "JUP", name: "Jupiter", price: 0.8, liq: 3_000_000 },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: "BONK", name: "Bonk", price: 0.00002, liq: 1_200_000 },
  RUGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx: { symbol: "RUG", name: "Sketchy Coin", price: 0.5, liq: 800 },
};

const sleep = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const rid = () => Math.random().toString(36).slice(2, 10);

function load(): Record<string, Bill> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; }
}
function save(b: Record<string, Bill>) { localStorage.setItem(KEY, JSON.stringify(b)); }

export const mock = {
  async fakeSign(): Promise<string> {
    await sleep(1200);
    return "MOCK" + rid();
  },

  async rates(): Promise<RatesResponse> {
    await sleep(150);
    return { usdcPer: RATES, fetchedAt: new Date().toISOString() };
  },

  async createBill(input: CreateBillInput): Promise<{ id: string }> {
    await sleep();
    const rate = RATES[input.fiatCurrency];
    const toAtomic = (fiat: number) => String(Math.round((fiat / rate) * 1_000_000));
    const id = rid();
    const bill: Bill = {
      id,
      title: input.title,
      hostName: input.hostName || null,
      hostWallet: input.hostWallet,
      hostUsdcAta: "MockATA" + input.hostWallet.slice(0, 8),
      hostAtaExists: true,
      fiatCurrency: input.fiatCurrency,
      totalFiatAmount: input.totalFiatAmount.toFixed(2),
      fiatPerUsdcRate: String(rate),
      totalUsdcAtomic: toAtomic(input.totalFiatAmount),
      status: "OPEN",
      createdAt: new Date().toISOString(),
      participants: input.participants.map((p) => ({
        id: rid(), name: p.name, shareFiatAmount: p.shareFiatAmount.toFixed(2),
        shareUsdcAtomic: toAtomic(p.shareFiatAmount), status: "PENDING", payment: null,
      })),
    };
    const all = load(); all[id] = bill; save(all);
    return { id };
  },

  async getBill(id: string): Promise<Bill> {
    await sleep(200);
    const b = load()[id];
    if (!b) throw new Error("Bill not found");
    return b;
  },

  async eligibility(billId: string, participantId: string, tokens: WalletToken[]): Promise<EligibleToken[]> {
    await sleep();
    const bill = load()[billId];
    const p = bill?.participants.find((x) => x.id === participantId);
    const needUsd = p ? Number(p.shareUsdcAtomic) / 1e6 : 0;
    return tokens.map((t) => {
      const k = KNOWN[t.mint];
      const value = k ? t.uiAmount * k.price : null;
      let reason: EligibleToken["reason"] = null;
      if (!k) reason = "NO_PRICE";
      else if (k.liq < MIN_LIQUIDITY_USD) reason = "LOW_LIQUIDITY";
      else if ((value ?? 0) < needUsd * 1.02) reason = "INSUFFICIENT_BALANCE";
      return {
        mint: t.mint, symbol: k?.symbol ?? t.symbol ?? "???", name: k?.name ?? "Unknown token", logoUrl: null,
        uiAmount: t.uiAmount, decimals: t.decimals, priceUsd: k?.price ?? null, valueUsd: value,
        liquidityUsd: k?.liq ?? null, eligible: reason === null, reason,
      };
    });
  },

  async quote(billId: string, participantId: string, inputMint: string, slippageBps: number): Promise<JupiterQuote> {
    await sleep();
    const p = load()[billId]?.participants.find((x) => x.id === participantId);
    const k = KNOWN[inputMint];
    if (!p || !k) throw new Error("No route for this token. Pick another one.");
    const usd = Number(p.shareUsdcAtomic) / 1e6;
    const ui = usd / k.price;
    return {
      inputMint, inAmount: String(Math.ceil(ui * 1e9)), inAmountUi: ui,
      maxInAmount: String(Math.ceil(ui * (1 + slippageBps / 1e4) * 1e9)),
      outUsdcAtomic: p.shareUsdcAtomic, slippageBps,
    };
  },

  async verify(billId: string, input: VerifyPaymentInput): Promise<VerifyPaymentResponse> {
    await sleep(1200);
    const all = load();
    const bill = all[billId];
    const p = bill?.participants.find((x) => x.id === input.participantId);
    if (!bill || !p) throw new Error("Bill not found");
    p.status = "PAID";
    p.payment = {
      txSignature: input.txSignature, paidTokenSymbol: input.paidTokenSymbol,
      paidTokenAmount: input.paidTokenAmount, payerWallet: input.payerWallet, verifiedAt: new Date().toISOString(),
    };
    if (bill.participants.every((x) => x.status === "PAID")) bill.status = "SETTLED";
    save(all);
    return { participant: p, billStatus: bill.status };
  },
};
