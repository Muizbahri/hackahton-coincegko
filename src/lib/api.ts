// The ONLY place the frontend talks to the backend. Switches to mock data via NEXT_PUBLIC_USE_MOCK=true.
import { mock } from "./mock";
import type {
  Bill, CreateBillInput, EligibleToken, JupiterQuote, RatesResponse,
  VerifyPaymentInput, VerifyPaymentResponse, WalletToken,
} from "./types";

export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";

async function http<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

export const api = {
  rates: (): Promise<RatesResponse> => (USE_MOCK ? mock.rates() : http("/api/rates")),

  createBill: (input: CreateBillInput): Promise<{ id: string }> =>
    USE_MOCK ? mock.createBill(input) : http("/api/bills", input),

  getBill: (id: string): Promise<Bill> => (USE_MOCK ? mock.getBill(id) : http(`/api/bills/${id}`)),

  eligibility: async (billId: string, participantId: string, tokens: WalletToken[]): Promise<EligibleToken[]> =>
    USE_MOCK
      ? mock.eligibility(billId, participantId, tokens)
      : (await http<{ tokens: EligibleToken[] }>("/api/tokens/eligibility", { billId, participantId, tokens })).tokens,

  quote: (billId: string, participantId: string, inputMint: string, slippageBps = 100): Promise<JupiterQuote> =>
    USE_MOCK
      ? mock.quote(billId, participantId, inputMint, slippageBps)
      : http("/api/jupiter/quote", { billId, participantId, inputMint, slippageBps }),

  swapTx: async (
    billId: string, participantId: string, inputMint: string, payerWallet: string, slippageBps = 100,
  ): Promise<string> =>
    (await http<{ swapTransaction: string }>("/api/jupiter/swap", {
      billId, participantId, inputMint, payerWallet, slippageBps,
    })).swapTransaction,

  verify: (billId: string, input: VerifyPaymentInput): Promise<VerifyPaymentResponse> =>
    USE_MOCK ? mock.verify(billId, input) : http(`/api/bills/${billId}/payments/verify`, input),
};
