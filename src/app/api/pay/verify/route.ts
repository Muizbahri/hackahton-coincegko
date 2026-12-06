import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  handleRouteError,
  jsonError,
  zodErrorResponse,
} from "@/lib/api-response";
import {
  billIdParamSchema,
  serializeParticipant,
  solanaAddressSchema,
} from "@/lib/bills";
import { prisma } from "@/lib/prisma";
import {
  getSolscanTxUrl,
  isValidSolanaSignature,
  usdcDecimalToAtomicString,
  verifyUsdcPaymentTransaction,
} from "@/lib/solana";
import type { ApiErrorResponse, PayVerifyResponse } from "@/types/bill";

const payVerifyRequestSchema = z.object({
  billId: billIdParamSchema,
  participantId: billIdParamSchema,
  txSignature: z
    .string()
    .trim()
    .refine(isValidSolanaSignature, {
      message: "Must be a valid Solana transaction signature",
    }),
  payerWallet: solanaAddressSchema,
  paidTokenMint: solanaAddressSchema,
  paidTokenSymbol: z
    .string()
    .trim()
    .min(1, "paidTokenSymbol is required")
    .max(20, "paidTokenSymbol is too long")
    .transform((value) => value.toUpperCase()),
});

export async function POST(
  request: NextRequest,
): Promise<NextResponse<PayVerifyResponse | ApiErrorResponse>> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400, {
      code: "INVALID_JSON",
    });
  }

  const parsed = payVerifyRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return zodErrorResponse(parsed.error);
  }

  const {
    billId,
    participantId,
    txSignature,
    payerWallet,
    paidTokenMint,
    paidTokenSymbol,
  } = parsed.data;

  try {
    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      include: {
        participants: true,
      },
    });

    if (!bill) {
      return jsonError("Bill not found.", 404, { code: "BILL_NOT_FOUND" });
    }

    const participant = bill.participants.find((p) => p.id === participantId);
    if (!participant) {
      return jsonError("Participant not found on this bill.", 404, {
        code: "PARTICIPANT_NOT_FOUND",
      });
    }

    // Idempotent handling if the client retries verification for the same verified tx
    if (participant.status === "PAID") {
      if (participant.txSignature === txSignature) {
        const billFullyPaid = bill.participants.every(
          (p) => p.status === "PAID",
        );
        return NextResponse.json<PayVerifyResponse>(
          {
            verified: true,
            participant: serializeParticipant(participant),
            billFullyPaid,
            solscanUrl: getSolscanTxUrl(txSignature),
          },
          { status: 200 },
        );
      }
      return jsonError(
        "This participant has already been paid with a different transaction.",
        409,
        { code: "ALREADY_PAID" },
      );
    }

    // Prevent reusing a transaction signature across different participants/bills
    const existingTxUse = await prisma.participant.findUnique({
      where: { txSignature },
      select: { id: true },
    });

    if (existingTxUse) {
      return jsonError(
        "This transaction signature has already been used for another payment.",
        409,
        { code: "TX_SIGNATURE_REPLAY" },
      );
    }

    const expectedUsdcAtomic = usdcDecimalToAtomicString(
      participant.shareUsdcAmount.toFixed(6),
    );

    // Verify directly on Solana RPC that the tx succeeded and USDC reached Host's ATA
    await verifyUsdcPaymentTransaction({
      txSignature,
      hostWallet: bill.hostWallet,
      expectedUsdcAtomic,
      payerWallet,
    });

    const paidAt = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const updatedCount = await tx.participant.updateMany({
        where: {
          id: participantId,
          billId,
          status: "UNPAID",
        },
        data: {
          status: "PAID",
          payerWallet,
          paidTokenMint,
          paidTokenSymbol,
          txSignature,
          paidAt,
        },
      });

      const currentParticipant = await tx.participant.findUniqueOrThrow({
        where: { id: participantId },
      });

      if (
        updatedCount.count === 0 &&
        currentParticipant.txSignature !== txSignature
      ) {
        return { conflict: true as const };
      }

      const unpaidRemaining = await tx.participant.count({
        where: {
          billId,
          status: "UNPAID",
        },
      });

      return {
        conflict: false as const,
        participant: currentParticipant,
        billFullyPaid: unpaidRemaining === 0,
      };
    });

    if (result.conflict) {
      return jsonError(
        "This participant was already paid by another transaction.",
        409,
        { code: "ALREADY_PAID" },
      );
    }

    return NextResponse.json<PayVerifyResponse>(
      {
        verified: true,
        participant: serializeParticipant(result.participant),
        billFullyPaid: result.billFullyPaid,
        solscanUrl: getSolscanTxUrl(txSignature),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError("POST /api/pay/verify", error);
  }
}
