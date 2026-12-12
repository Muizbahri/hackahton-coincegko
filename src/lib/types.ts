// Shared API shapes. See docs/API_CONTRACT.md. USDC atomic amounts are strings (1 USDC = "1000000").

export const CURRENCIES = ["MYR", "USD", "EUR", "SGD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export type RatesResponse = {
  usdcPer: Record<Currency, number>; // units of fiat per 1 USDC
  fetchedAt: string;
};

export type CreateBillInput = {
  title: string;
  hostName?: string;
  hostWallet: string;
  fiatCurrency: Currency;
  totalFiatAmount: number;
  splitMode: "EQUAL" | "CUSTOM";
  participants: { name: string; shareFiatAmount: number }[];
};

export type PaymentMethod = "DIRECT_USDC" | "JUPITER_EXACT_OUT";

export type PaymentReceipt = {
  txSignature: string;
  paidTokenSymbol: string;
  paidTokenAmount: string;
  payerWallet: string;
  verifiedAt: string;
};

export type Participant = {
  id: string;
  name: string;
  shareFiatAmount: string;
  shareUsdcAtomic: string;
  status: "PENDING" | "PAID";
  payment: PaymentReceipt | null;
};

export type Bill = {
  id: string;
  title: string;
  hostName: string | null;
  hostWallet: string;
  hostUsdcAta: string;
  hostAtaExists: boolean;
  fiatCurrency: Currency;
  totalFiatAmount: string;
  fiatPerUsdcRate: string;
  totalUsdcAtomic: string;
  status: "OPEN" | "SETTLED";
  createdAt: string;
  participants: Participant[];
};

export type WalletToken = {
  mint: string;
  symbol?: string;
  uiAmount: number;
  decimals: number;
};

export type IneligibleReason = "LOW_LIQUIDITY" | "INSUFFICIENT_BALANCE" | "NO_PRICE";

export type EligibleToken = {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  uiAmount: number;
  decimals: number;
  priceUsd: number | null;
  valueUsd: number | null;
  liquidityUsd: number | null;
  eligible: boolean;
  reason: IneligibleReason | null;
};

export type JupiterQuote = {
  inputMint: string;
  inAmount: string;
  inAmountUi: number;
  maxInAmount: string;
  outUsdcAtomic: string;
  slippageBps: number;
};

export type VerifyPaymentInput = {
  participantId: string;
  txSignature: string;
  payerWallet: string;
  paidTokenMint: string;
  paidTokenSymbol: string;
  paidTokenAmount: string;
  paymentMethod: PaymentMethod;
};

export type VerifyPaymentResponse = {
  participant: Participant;
  billStatus: "OPEN" | "SETTLED";
};
