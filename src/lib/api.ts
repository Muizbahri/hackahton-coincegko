// The ONLY place the frontend talks to the backend.
// Switches to in-browser mock mode only when NEXT_PUBLIC_USE_MOCK=true.
import type {
  ApiErrorResponse,
  CreateBillRequest,
  CreateBillResponse,
  FiatCurrency,
  GetBillResponse,
  PayQuoteRequest,
  PayQuoteResponse,
  PayTransactionRequest,
  PayTransactionResponse,
  PayVerifyRequest,
  PayVerifyResponse,
  PricesResponse,
  WalletTokensRequest,
  WalletTokensResponse,
} from "@/types/bill";
import { mock } from "./mock";

export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";

const VERIFY_TX_NOT_FOUND_RETRIES = 3;
const VERIFY_TX_RETRY_DELAY_MS = 2_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: Record<string, string[]>;

  constructor(
    message: string,
    status: number,
    options?: { code?: string; details?: Record<string, string[]> },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = options?.code;
    this.details = options?.details;
  }
}

function extractApiErrorMessage(data: Partial<ApiErrorResponse>): string {
  if (data.details && typeof data.details === "object") {
    for (const messages of Object.values(data.details)) {
      if (Array.isArray(messages) && messages.length > 0 && messages[0]) {
        return messages[0];
      }
    }
  }
  return data.error || "Something went wrong. Please try again.";
}

async function http<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as Partial<ApiErrorResponse>;
  if (!res.ok) {
    throw new ApiError(extractApiErrorMessage(data), res.status, {
      code: data.code,
      details: data.details,
    });
  }
  return data as T;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const api = {
  prices: (params?: {
    currency?: FiatCurrency;
    amount?: number;
  }): Promise<PricesResponse> => {
    if (USE_MOCK) return mock.prices(params);
    const query = new URLSearchParams();
    if (params?.currency) query.set("currency", params.currency);
    if (params?.amount !== undefined) query.set("amount", String(params.amount));
    const qs = query.toString();
    return http<PricesResponse>(qs ? `/api/prices?${qs}` : "/api/prices");
  },

  createBill: (input: CreateBillRequest): Promise<CreateBillResponse> =>
    USE_MOCK
      ? mock.createBill(input)
      : http<CreateBillResponse>("/api/bills", input),

  getBill: (id: string): Promise<GetBillResponse> =>
    USE_MOCK
      ? mock.getBill(id)
      : http<GetBillResponse>(`/api/bills/${encodeURIComponent(id)}`),

  walletTokens: (input: WalletTokensRequest): Promise<WalletTokensResponse> =>
    USE_MOCK
      ? mock.walletTokens(input)
      : http<WalletTokensResponse>("/api/wallet-tokens", input),

  payQuote: (input: PayQuoteRequest): Promise<PayQuoteResponse> =>
    USE_MOCK
      ? mock.payQuote(input)
      : http<PayQuoteResponse>("/api/pay/quote", input),

  payTransaction: (
    input: PayTransactionRequest,
  ): Promise<PayTransactionResponse> =>
    USE_MOCK
      ? mock.payTransaction(input)
      : http<PayTransactionResponse>("/api/pay/transaction", input),

  verifyPayment: async (input: PayVerifyRequest): Promise<PayVerifyResponse> => {
    if (USE_MOCK) return mock.verifyPayment(input);

    let lastError: unknown;
    for (let attempt = 0; attempt <= VERIFY_TX_NOT_FOUND_RETRIES; attempt++) {
      try {
        return await http<PayVerifyResponse>("/api/pay/verify", input);
      } catch (err) {
        lastError = err;
        const isNotIndexedYet =
          err instanceof ApiError &&
          err.status === 404 &&
          err.code === "TX_NOT_FOUND";

        if (!isNotIndexedYet || attempt === VERIFY_TX_NOT_FOUND_RETRIES) {
          throw err;
        }
        await sleep(VERIFY_TX_RETRY_DELAY_MS);
      }
    }
    throw lastError;
  },
};
