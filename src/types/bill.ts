export const FIAT_CURRENCIES = ["MYR", "USD", "EUR", "SGD"] as const;
export type FiatCurrency = (typeof FIAT_CURRENCIES)[number];

export const PARTICIPANT_STATUSES = ["UNPAID", "PAID"] as const;
export type ParticipantStatus = (typeof PARTICIPANT_STATUSES)[number];

export const SPLIT_MODES = ["EQUAL", "CUSTOM"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

export const PAYMENT_MODES = ["DIRECT_USDC", "JUPITER_SWAP"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export interface Participant {
  id: string;
  billId: string;
  name: string;
  shareFiatAmount: number;
  shareUsdcAmount: number;
  /** Exact 6-decimal USDC atomic units as a string (e.g. "1500000" = 1.5 USDC). */
  shareUsdcAtomic: string;
  status: ParticipantStatus;
  payerWallet: string | null;
  paidTokenMint: string | null;
  paidTokenSymbol: string | null;
  txSignature: string | null;
  solscanUrl: string | null;
  paidAt: string | null;
}

export interface Bill {
  id: string;
  title: string;
  hostName: string | null;
  hostWallet: string;
  hostUsdcAta: string;
  hostUsdcAtaExists: boolean;
  fiatCurrency: FiatCurrency;
  totalFiatAmount: number;
  totalUsdcAmount: number;
  /** Exact 6-decimal USDC atomic units as a string. */
  totalUsdcAtomic: string;
  /** Local fiat units per 1 USDC (e.g. 4.45 MYR = 1 USDC). */
  exchangeRate: number;
  createdAt: string;
  shareUrl: string;
  paidCount: number;
  totalParticipants: number;
  isFullyPaid: boolean;
  participants: Participant[];
}

export interface WalletToken {
  mint: string;
  symbol: string;
  name: string;
  logoUri: string | null;
  decimals: number;
  balance: number;
  /** Raw token amount in smallest integer units as a string. */
  rawBalance: string;
  priceUsd: number | null;
  balanceUsd: number | null;
  /** Combined Solana DEX pool reserve in USD from CoinGecko Onchain API. */
  totalReserveUsd: number | null;
  /** Estimated token input required (includes ~1.5% swap slippage buffer for non-USDC tokens). */
  estimatedInputAmount: number | null;
  isUsdc: boolean;
  isNativeSol: boolean;
  hasEnoughBalance: boolean;
  /** True for USDC or tokens with pool liquidity >= $10,000 USD. */
  isLiquid: boolean;
  isEligible: boolean;
  ineligibleReason: string | null;
}

// ---------------------------------------------------------------------------
// Phase 1: Bill CRUD API Payloads
// ---------------------------------------------------------------------------

export interface CreateBillParticipantInput {
  name: string;
  /** Required when splitMode is "CUSTOM"; ignored when splitMode is "EQUAL". */
  shareFiatAmount?: number;
}

export interface CreateBillRequest {
  title: string;
  hostName?: string;
  hostWallet: string;
  fiatCurrency: FiatCurrency;
  totalFiatAmount: number;
  splitMode: SplitMode;
  participants: CreateBillParticipantInput[];
}

export interface CreateBillResponse {
  bill: Bill;
  shareUrl: string;
  hostUsdcAta: string;
  hostUsdcAtaExists: boolean;
  ataCheckUnavailable?: boolean;
  warning: string | null;
}

export interface GetBillResponse {
  bill: Bill;
  ataCheckUnavailable?: boolean;
}

// ---------------------------------------------------------------------------
// Phase 2: CoinGecko Analyst API Payloads
// ---------------------------------------------------------------------------

export interface PricesResponse {
  baseToken: "USDC";
  /** Fiat units per 1 USDC for all supported currencies. */
  rates: Record<FiatCurrency, number>;
  currency?: FiatCurrency;
  /** Selected currency's fiat units per 1 USDC (when currency query param is set). */
  rate?: number;
  fiatAmount?: number;
  usdcAmount?: number;
  usdcAtomic?: string;
  timestamp: string;
  source: "coingecko";
}

export interface WalletTokensRequest {
  walletAddress: string;
  requiredUsdcAmount: number;
}

export interface WalletTokensResponse {
  walletAddress: string;
  requiredUsdcAmount: number;
  minLiquidityUsd: number;
  slippageBufferPercent: number;
  tokens: WalletToken[];
  timestamp: string;
  source: "coingecko";
}

// ---------------------------------------------------------------------------
// Phase 3: Solana & Jupiter Payment Payloads
// ---------------------------------------------------------------------------

export interface PayQuoteRequest {
  billId: string;
  participantId: string;
  inputTokenMint: string;
  /** Optional slippage tolerance in basis points for Jupiter ExactOut swaps (default 50 = 0.5%). */
  slippageBps?: number;
}

export interface PayQuoteResponse {
  mode: PaymentMode;
  inputTokenMint: string;
  expectedUsdcAmount: number;
  expectedUsdcAtomic: string;
  /** Human-readable estimated input token amount. */
  estimatedInputAmount: string;
  /** Raw integer input amount in input token base units. */
  estimatedInputRaw: string;
  /** Maximum input token amount accounting for slippage (equals estimatedInputAmount for DIRECT_USDC). */
  maxInputAmount: string;
  /** Raw integer maximum input amount in input token base units. */
  maxInputRaw: string;
  slippageBps: number;
  priceImpactPct: string | null;
  hostUsdcAta: string;
  hostUsdcAtaExists: boolean;
}

export interface PayTransactionRequest {
  billId: string;
  participantId: string;
  payerWallet: string;
  inputTokenMint: string;
  /** Optional slippage tolerance in basis points for Jupiter ExactOut swaps (default 50 = 0.5%). */
  slippageBps?: number;
}

export interface PayTransactionResponse {
  /** Base64-encoded unsigned VersionedTransaction (v0) ready for wallet signing. */
  transactionBase64: string;
  mode: PaymentMode;
  expectedUsdcAmount: number;
  expectedUsdcAtomic: string;
  /** Human-readable estimated input token amount. */
  estimatedInputAmount: string;
  /** Raw integer input amount in input token base units. */
  estimatedInputRaw: string;
  /** Maximum input token amount accounting for slippage (equals estimatedInputAmount for DIRECT_USDC). */
  maxInputAmount: string;
  inputTokenMint: string;
  hostUsdcAta: string;
  hostAtaCreatedInTx: boolean;
  /** Last valid block height paired with the compiled transaction's recentBlockhash. */
  lastValidBlockHeight?: number;
}

export interface PayVerifyRequest {
  billId: string;
  participantId: string;
  txSignature: string;
  payerWallet: string;
  paidTokenMint: string;
  paidTokenSymbol: string;
}

export interface PayVerifyResponse {
  verified: true;
  participant: Participant;
  billFullyPaid: boolean;
  solscanUrl: string;
}

// ---------------------------------------------------------------------------
// Standard API Error Payload
// ---------------------------------------------------------------------------

export interface ApiErrorResponse {
  error: string;
  code?: string;
  details?: Record<string, string[]>;
}
