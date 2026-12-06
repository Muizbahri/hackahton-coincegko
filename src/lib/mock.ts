// In-browser mock backend (localStorage). Enabled ONLY when NEXT_PUBLIC_USE_MOCK=true.
import type {
  Bill,
  CreateBillRequest,
  CreateBillResponse,
  FiatCurrency,
  GetBillResponse,
  Participant,
  PayQuoteRequest,
  PayQuoteResponse,
  PayTransactionRequest,
  PayTransactionResponse,
  PayVerifyRequest,
  PayVerifyResponse,
  PricesResponse,
  WalletToken,
  WalletTokensRequest,
  WalletTokensResponse,
} from "@/types/bill";
import { MIN_LIQUIDITY_USD, SOL_MINT, USDC_MINT, equalSplit, solscanTx } from "./format";

const KEY = "splitchain.mock.bills.v2";
const RATES: Record<FiatCurrency, number> = {
  MYR: 4.45,
  USD: 1,
  EUR: 0.92,
  SGD: 1.34,
};

const MOCK_TOKENS: Array<{
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: number;
  priceUsd: number;
  reserveUsd: number;
}> = [
  {
    mint: USDC_MINT,
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    balance: 1_000,
    priceUsd: 1,
    reserveUsd: 90_000_000,
  },
  {
    mint: SOL_MINT,
    symbol: "SOL",
    name: "Solana",
    decimals: 9,
    balance: 2,
    priceUsd: 150,
    reserveUsd: 25_000_000,
  },
  {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    decimals: 6,
    balance: 5_000,
    priceUsd: 0.8,
    reserveUsd: 3_000_000,
  },
  {
    mint: "RUGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    symbol: "RUG",
    name: "Sketchy Coin",
    decimals: 6,
    balance: 99_999,
    priceUsd: 0.5,
    reserveUsd: 800,
  },
];

const sleep = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const rid = () => Math.random().toString(36).slice(2, 10);

function load(): Record<string, Bill> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

function save(bills: Record<string, Bill>) {
  localStorage.setItem(KEY, JSON.stringify(bills));
}

export const mock = {
  async fakeSign(): Promise<string> {
    await sleep(900);
    return `MOCK${rid()}${rid()}${rid()}${rid()}${rid()}${rid()}${rid()}${rid()}`.slice(0, 88);
  },

  async prices(params?: {
    currency?: FiatCurrency;
    amount?: number;
  }): Promise<PricesResponse> {
    await sleep(120);
    const payload: PricesResponse = {
      baseToken: "USDC",
      rates: RATES,
      timestamp: new Date().toISOString(),
      source: "coingecko",
    };
    if (params?.currency) {
      const rate = RATES[params.currency];
      payload.currency = params.currency;
      payload.rate = rate;
      if (params.amount !== undefined) {
        const usdcMicro = Math.round((params.amount / rate) * 1_000_000);
        payload.fiatAmount = params.amount;
        payload.usdcAmount = Number((usdcMicro / 1_000_000).toFixed(6));
        payload.usdcAtomic = String(usdcMicro);
      }
    }
    return payload;
  },

  async createBill(input: CreateBillRequest): Promise<CreateBillResponse> {
    await sleep();
    const rate = RATES[input.fiatCurrency];
    const id = rid();
    const totalUsdcMicro = Math.round((input.totalFiatAmount / rate) * 1_000_000);
    const sharesFiat =
      input.splitMode === "EQUAL"
        ? equalSplit(input.totalFiatAmount, input.participants.length)
        : input.participants.map((p) => p.shareFiatAmount ?? 0);

    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "http://localhost:3000";
    const shareUrl = `${origin}/pay/${id}`;
    const hostUsdcAta = `MockATA${input.hostWallet.slice(0, 8)}`;

    let allocatedUsdc = 0;
    const participants: Participant[] = input.participants.map((p, i) => {
      const fiat = Number((sharesFiat[i] ?? 0).toFixed(2));
      const shareMicro =
        i === input.participants.length - 1
          ? totalUsdcMicro - allocatedUsdc
          : Math.max(1, Math.round((fiat / input.totalFiatAmount) * totalUsdcMicro));
      allocatedUsdc += shareMicro;
      return {
        id: rid(),
        billId: id,
        name: p.name,
        shareFiatAmount: fiat,
        shareUsdcAmount: Number((shareMicro / 1_000_000).toFixed(6)),
        shareUsdcAtomic: String(shareMicro),
        status: "UNPAID",
        payerWallet: null,
        paidTokenMint: null,
        paidTokenSymbol: null,
        txSignature: null,
        solscanUrl: null,
        paidAt: null,
      };
    });

    const bill: Bill = {
      id,
      title: input.title,
      hostName: input.hostName?.trim() || null,
      hostWallet: input.hostWallet,
      hostUsdcAta,
      hostUsdcAtaExists: true,
      fiatCurrency: input.fiatCurrency,
      totalFiatAmount: Number(input.totalFiatAmount.toFixed(2)),
      totalUsdcAmount: Number((totalUsdcMicro / 1_000_000).toFixed(6)),
      totalUsdcAtomic: String(totalUsdcMicro),
      exchangeRate: rate,
      createdAt: new Date().toISOString(),
      shareUrl,
      paidCount: 0,
      totalParticipants: participants.length,
      isFullyPaid: false,
      participants,
    };

    const all = load();
    all[id] = bill;
    save(all);

    return {
      bill,
      shareUrl,
      hostUsdcAta,
      hostUsdcAtaExists: true,
      warning: null,
    };
  },

  async getBill(id: string): Promise<GetBillResponse> {
    await sleep(150);
    const bill = load()[id];
    if (!bill) throw new Error("Bill not found.");
    return { bill };
  },

  async walletTokens(input: WalletTokensRequest): Promise<WalletTokensResponse> {
    await sleep();
    const tokens: WalletToken[] = MOCK_TOKENS.map((t) => {
      const isUsdc = t.mint === USDC_MINT;
      const isNativeSol = t.mint === SOL_MINT;
      const balanceUsd = Number((t.balance * t.priceUsd).toFixed(4));
      const isLiquid = isUsdc || t.reserveUsd >= MIN_LIQUIDITY_USD;
      const estimatedInputAmount = isUsdc
        ? input.requiredUsdcAmount
        : Number(((input.requiredUsdcAmount * 1.015) / t.priceUsd).toFixed(6));
      const spendable = isNativeSol ? Math.max(0, t.balance - 0.003) : t.balance;
      const hasEnoughBalance = spendable >= estimatedInputAmount;
      const isEligible = isLiquid && hasEnoughBalance;

      let ineligibleReason: string | null = null;
      if (!isEligible) {
        if (!isLiquid) {
          ineligibleReason = `Low pool liquidity (under $${MIN_LIQUIDITY_USD.toLocaleString("en-US")} USD)`;
        } else {
          ineligibleReason = "Insufficient balance to cover your share";
        }
      }

      return {
        mint: t.mint,
        symbol: t.symbol,
        name: t.name,
        logoUri: null,
        decimals: t.decimals,
        balance: t.balance,
        rawBalance: String(Math.round(t.balance * 10 ** t.decimals)),
        priceUsd: t.priceUsd,
        balanceUsd,
        totalReserveUsd: t.reserveUsd,
        estimatedInputAmount,
        isUsdc,
        isNativeSol,
        hasEnoughBalance,
        isLiquid,
        isEligible,
        ineligibleReason,
      };
    });

    return {
      walletAddress: input.walletAddress,
      requiredUsdcAmount: input.requiredUsdcAmount,
      minLiquidityUsd: MIN_LIQUIDITY_USD,
      slippageBufferPercent: 1.5,
      tokens,
      timestamp: new Date().toISOString(),
      source: "coingecko",
    };
  },

  async payQuote(input: PayQuoteRequest): Promise<PayQuoteResponse> {
    await sleep();
    const bill = load()[input.billId];
    const participant = bill?.participants.find((p) => p.id === input.participantId);
    const token = MOCK_TOKENS.find((t) => t.mint === input.inputTokenMint);
    if (!bill || !participant || !token) {
      throw new Error("No swap route available for this token.");
    }
    const isUsdc = token.mint === USDC_MINT;
    const slippageBps = isUsdc ? 0 : (input.slippageBps ?? 50);
    const estimated = isUsdc
      ? participant.shareUsdcAmount
      : participant.shareUsdcAmount / token.priceUsd;
    const maxInput = estimated * (1 + slippageBps / 10_000);
    const rawEst = String(Math.ceil(estimated * 10 ** token.decimals));
    const rawMax = String(Math.ceil(maxInput * 10 ** token.decimals));

    return {
      mode: isUsdc ? "DIRECT_USDC" : "JUPITER_SWAP",
      inputTokenMint: token.mint,
      expectedUsdcAmount: participant.shareUsdcAmount,
      expectedUsdcAtomic: participant.shareUsdcAtomic,
      estimatedInputAmount: estimated.toFixed(6).replace(/\.?0+$/, ""),
      estimatedInputRaw: rawEst,
      maxInputAmount: maxInput.toFixed(6).replace(/\.?0+$/, ""),
      maxInputRaw: rawMax,
      slippageBps,
      priceImpactPct: isUsdc ? null : "0.01",
      hostUsdcAta: bill.hostUsdcAta,
      hostUsdcAtaExists: bill.hostUsdcAtaExists,
    };
  },

  async payTransaction(
    input: PayTransactionRequest,
  ): Promise<PayTransactionResponse> {
    const quote = await this.payQuote({
      billId: input.billId,
      participantId: input.participantId,
      inputTokenMint: input.inputTokenMint,
      slippageBps: input.slippageBps,
    });
    return {
      transactionBase64: "",
      mode: quote.mode,
      expectedUsdcAmount: quote.expectedUsdcAmount,
      expectedUsdcAtomic: quote.expectedUsdcAtomic,
      estimatedInputAmount: quote.estimatedInputAmount,
      estimatedInputRaw: quote.estimatedInputRaw,
      maxInputAmount: quote.maxInputAmount,
      inputTokenMint: quote.inputTokenMint,
      hostUsdcAta: quote.hostUsdcAta,
      hostAtaCreatedInTx: false,
    };
  },

  async verifyPayment(input: PayVerifyRequest): Promise<PayVerifyResponse> {
    await sleep(600);
    const all = load();
    const bill = all[input.billId];
    const participant = bill?.participants.find((p) => p.id === input.participantId);
    if (!bill || !participant) throw new Error("Bill not found.");

    const solscanUrl = solscanTx(input.txSignature);
    participant.status = "PAID";
    participant.payerWallet = input.payerWallet;
    participant.paidTokenMint = input.paidTokenMint;
    participant.paidTokenSymbol = input.paidTokenSymbol;
    participant.txSignature = input.txSignature;
    participant.solscanUrl = solscanUrl;
    participant.paidAt = new Date().toISOString();

    bill.paidCount = bill.participants.filter((p) => p.status === "PAID").length;
    bill.isFullyPaid =
      bill.totalParticipants > 0 && bill.paidCount === bill.totalParticipants;
    save(all);

    return {
      verified: true,
      participant,
      billFullyPaid: bill.isFullyPaid,
      solscanUrl,
    };
  },
};
