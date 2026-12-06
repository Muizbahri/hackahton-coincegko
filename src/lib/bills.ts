import type {
  Bill as PrismaBill,
  Participant as PrismaParticipant,
} from "@prisma/client";
import { z } from "zod";

import {
  SOLANA_USDC_ATOMIC_MULTIPLIER,
  getSolscanTxUrl,
  isValidSolanaAddress,
  usdcDecimalToAtomicString,
} from "@/lib/solana";
import {
  FIAT_CURRENCIES,
  SPLIT_MODES,
  type Bill,
  type Participant,
} from "@/types/bill";

const MAX_BILL_FIAT_AMOUNT = 1_000_000;
const MAX_PARTICIPANTS = 50;

function hasAtMostTwoDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

export const solanaAddressSchema = z
  .string()
  .trim()
  .refine(isValidSolanaAddress, {
    message: "Must be a valid Solana wallet address",
  });

export const billIdParamSchema = z
  .string()
  .trim()
  .min(1, "Bill ID is required")
  .max(64, "Invalid Bill ID")
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid Bill ID format");

const participantInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Participant name is required")
    .max(60, "Participant name must be 60 characters or fewer"),
  shareFiatAmount: z
    .number()
    .finite()
    .positive("Share amount must be greater than 0")
    .min(0.01, "Share amount must be at least 0.01")
    .max(MAX_BILL_FIAT_AMOUNT, "Share amount exceeds limit")
    .refine(hasAtMostTwoDecimals, {
      message: "Share amount can have at most 2 decimal places",
    })
    .optional(),
});

export const createBillSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Bill title is required")
      .max(100, "Bill title must be 100 characters or fewer"),
    hostName: z
      .string()
      .trim()
      .max(60, "Host name must be 60 characters or fewer")
      .optional()
      .transform((value) => (value && value.length > 0 ? value : null)),
    hostWallet: solanaAddressSchema,
    fiatCurrency: z.enum(FIAT_CURRENCIES),
    totalFiatAmount: z
      .number()
      .finite()
      .positive("Total amount must be greater than 0")
      .min(0.01, "Total amount must be at least 0.01")
      .max(MAX_BILL_FIAT_AMOUNT, "Total amount exceeds MVP limit"),
    splitMode: z.enum(SPLIT_MODES).default("EQUAL"),
    participants: z
      .array(participantInputSchema)
      .min(1, "Add at least 1 participant")
      .max(MAX_PARTICIPANTS, `Maximum ${MAX_PARTICIPANTS} participants allowed`),
  })
  .superRefine((data, ctx) => {
    if (!hasAtMostTwoDecimals(data.totalFiatAmount)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalFiatAmount"],
        message: "Total amount can have at most 2 decimal places",
      });
    }

    if (data.splitMode === "CUSTOM") {
      let sumCents = 0;
      let missingShare = false;

      data.participants.forEach((participant, index) => {
        if (participant.shareFiatAmount === undefined) {
          missingShare = true;
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["participants", index, "shareFiatAmount"],
            message: "Custom split requires shareFiatAmount for every participant",
          });
        } else {
          sumCents += Math.round(participant.shareFiatAmount * 100);
        }
      });

      if (!missingShare) {
        const totalCents = Math.round(data.totalFiatAmount * 100);
        if (sumCents !== totalCents) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["participants"],
            message: `Custom participant shares (${formatCents(sumCents)}) must equal total bill amount (${formatCents(totalCents)})`,
          });
        }
      }
    }
  });

export type ValidatedCreateBillInput = z.infer<typeof createBillSchema>;

export function formatCents(cents: number): string {
  const whole = Math.floor(cents / 100);
  const frac = Math.abs(cents % 100)
    .toString()
    .padStart(2, "0");
  return `${whole}.${frac}`;
}

export function formatMicroUsdc(microUsdc: number): string {
  const whole = Math.floor(microUsdc / SOLANA_USDC_ATOMIC_MULTIPLIER);
  const frac = Math.abs(microUsdc % SOLANA_USDC_ATOMIC_MULTIPLIER)
    .toString()
    .padStart(6, "0");
  return `${whole}.${frac}`;
}

export interface CalculatedParticipantShare {
  name: string;
  shareFiatDecimal: string;
  shareUsdcDecimal: string;
}

export interface CalculatedBillSplit {
  totalFiatDecimal: string;
  totalUsdcDecimal: string;
  exchangeRateDecimal: string;
  participants: CalculatedParticipantShare[];
}

/**
 * Splits bill fiat and USDC amounts using exact integer arithmetic (cents & micro-USDC)
 * so participant shares always sum cleanly to the bill total with zero rounding drift.
 */
export function calculateBillSplit(
  input: ValidatedCreateBillInput,
  exchangeRate: number,
): CalculatedBillSplit {
  const totalFiatCents = Math.round(input.totalFiatAmount * 100);
  const totalUsdcMicro = Math.round(
    (totalFiatCents / 100 / exchangeRate) * SOLANA_USDC_ATOMIC_MULTIPLIER,
  );
  const count = input.participants.length;

  if (totalUsdcMicro < count) {
    throw new Error(
      "Bill total is too small to split into valid USDC amounts for all participants",
    );
  }

  let fiatCentsPerParticipant: number[];
  let usdcMicroPerParticipant: number[];

  if (input.splitMode === "EQUAL") {
    const baseFiatCents = Math.floor(totalFiatCents / count);
    const fiatRemainder = totalFiatCents - baseFiatCents * count;
    fiatCentsPerParticipant = input.participants.map(
      (_, index) => baseFiatCents + (index < fiatRemainder ? 1 : 0),
    );

    const baseUsdcMicro = Math.floor(totalUsdcMicro / count);
    const usdcRemainder = totalUsdcMicro - baseUsdcMicro * count;
    usdcMicroPerParticipant = input.participants.map(
      (_, index) => baseUsdcMicro + (index < usdcRemainder ? 1 : 0),
    );
  } else {
    fiatCentsPerParticipant = input.participants.map((p) =>
      Math.round((p.shareFiatAmount ?? 0) * 100),
    );

    let allocatedUsdcMicro = 0;
    usdcMicroPerParticipant = fiatCentsPerParticipant.map((cents, index) => {
      if (index === count - 1) {
        return totalUsdcMicro - allocatedUsdcMicro;
      }
      const shareMicro = Math.max(
        1,
        Math.round((cents / totalFiatCents) * totalUsdcMicro),
      );
      allocatedUsdcMicro += shareMicro;
      return shareMicro;
    });

    // Guard against edge case where rounding pushed the last share <= 0
    if (usdcMicroPerParticipant[count - 1] <= 0) {
      throw new Error(
        "One or more custom shares are too small to represent in USDC",
      );
    }
  }

  return {
    totalFiatDecimal: formatCents(totalFiatCents),
    totalUsdcDecimal: formatMicroUsdc(totalUsdcMicro),
    exchangeRateDecimal: exchangeRate.toFixed(8),
    participants: input.participants.map((participant, index) => ({
      name: participant.name,
      shareFiatDecimal: formatCents(fiatCentsPerParticipant[index]),
      shareUsdcDecimal: formatMicroUsdc(usdcMicroPerParticipant[index]),
    })),
  };
}

export function buildShareUrl(billId: string, requestOrigin?: string): string {
  const configuredBase = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const baseUrl = (configuredBase || requestOrigin || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  return `${baseUrl}/pay/${encodeURIComponent(billId)}`;
}

export type BillWithParticipantsRecord = PrismaBill & {
  participants: PrismaParticipant[];
};

export function serializeParticipant(record: PrismaParticipant): Participant {
  const shareUsdcStr = record.shareUsdcAmount.toFixed(6);
  return {
    id: record.id,
    billId: record.billId,
    name: record.name,
    shareFiatAmount: Number(record.shareFiatAmount.toFixed(2)),
    shareUsdcAmount: Number(shareUsdcStr),
    shareUsdcAtomic: usdcDecimalToAtomicString(shareUsdcStr),
    status: record.status,
    payerWallet: record.payerWallet,
    paidTokenMint: record.paidTokenMint,
    paidTokenSymbol: record.paidTokenSymbol,
    txSignature: record.txSignature,
    solscanUrl: record.txSignature ? getSolscanTxUrl(record.txSignature) : null,
    paidAt: record.paidAt ? record.paidAt.toISOString() : null,
  };
}

export function serializeBill(
  record: BillWithParticipantsRecord,
  meta: {
    hostUsdcAta: string;
    hostUsdcAtaExists: boolean;
    shareUrl: string;
  },
): Bill {
  const participants = record.participants.map(serializeParticipant);
  const paidCount = participants.filter((p) => p.status === "PAID").length;
  const totalParticipants = participants.length;
  const totalUsdcStr = record.totalUsdcAmount.toFixed(6);

  return {
    id: record.id,
    title: record.title,
    hostName: record.hostName ?? null,
    hostWallet: record.hostWallet,
    hostUsdcAta: meta.hostUsdcAta,
    hostUsdcAtaExists: meta.hostUsdcAtaExists,
    fiatCurrency: record.fiatCurrency,
    totalFiatAmount: Number(record.totalFiatAmount.toFixed(2)),
    totalUsdcAmount: Number(totalUsdcStr),
    totalUsdcAtomic: usdcDecimalToAtomicString(totalUsdcStr),
    exchangeRate: Number(record.exchangeRate.toString()),
    createdAt: record.createdAt.toISOString(),
    shareUrl: meta.shareUrl,
    paidCount,
    totalParticipants,
    isFullyPaid: totalParticipants > 0 && paidCount === totalParticipants,
    participants,
  };
}
