// The ONLY place the frontend talks to the backend. Switches to mock data via NEXT_PUBLIC_USE_MOCK=true.
import { mock } from "./mock";
import type { CreateBillResponse, GetBillResponse, PricesResponse } from "@/types/bill";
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
  rates: async (): Promise<RatesResponse> => {
    if (USE_MOCK) return mock.rates();
    const { rates, timestamp } = await http<PricesResponse>("/api/prices");
    return { usdcPer: rates, fetchedAt: timestamp };
  },

  createBill: async (input: CreateBillInput): Promise<{ id: string }> => {
    if (USE_MOCK) return mock.createBill(input);
    const { bill } = await http<CreateBillResponse>("/api/bills", input);
    return { id: bill.id };
  },

  getBill: async (id: string): Promise<Bill> => {
    if (USE_MOCK) return mock.getBill(id);
    const { bill } = await http<GetBillResponse>(`/api/bills/${encodeURIComponent(id)}`);
    return {
      id: bill.id,
      title: bill.title,
      hostName: null,
      hostWallet: bill.hostWallet,
      hostUsdcAta: bill.hostUsdcAta,
      hostAtaExists: bill.hostUsdcAtaExists,
      fiatCurrency: bill.fiatCurrency,
      totalFiatAmount: String(bill.totalFiatAmount),
      totalUsdcAtomic: bill.totalUsdcAtomic,
      fiatPerUsdcRate: String(bill.exchangeRate),
      status: bill.isFullyPaid ? "SETTLED" : "OPEN",
      createdAt: bill.createdAt,
      participants: bill.participants.map((participant) => ({
        id: participant.id,
        name: participant.name,
        shareFiatAmount: String(participant.shareFiatAmount),
        shareUsdcAtomic: participant.shareUsdcAtomic,
        status: participant.status === "PAID" ? "PAID" : "PENDING",
        payment: participant.txSignature && participant.payerWallet && participant.paidTokenSymbol && participant.paidAt
          ? {
              txSignature: participant.txSignature,
              payerWallet: participant.payerWallet,
              paidTokenSymbol: participant.paidTokenSymbol,
              paidTokenAmount: "",
              verifiedAt: participant.paidAt,
            }
          : null,
      })),
    };
  },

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
