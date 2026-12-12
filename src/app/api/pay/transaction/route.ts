import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  handleRouteError,
  jsonError,
  zodErrorResponse,
} from "@/lib/api-response";
import { billIdParamSchema, solanaAddressSchema } from "@/lib/bills";
import {
  DEFAULT_SLIPPAGE_BPS,
  buildJupiterSwapTransaction,
  getJupiterExactOutQuote,
} from "@/lib/jupiter";
import { prisma } from "@/lib/prisma";
import {
  SOLANA_USDC_MINT_ADDRESS,
  SOLANA_WRAPPED_SOL_MINT_ADDRESS,
  buildDirectUsdcTransferTransaction,
  checkHostUsdcAta,
  formatRawAmountToDecimalString,
  getTokenMintDecimals,
  usdcDecimalToAtomicString,
} from "@/lib/solana";
import type { ApiErrorResponse, PayTransactionResponse } from "@/types/bill";

const payTransactionRequestSchema = z.object({
  billId: billIdParamSchema,
  participantId: billIdParamSchema,
  payerWallet: solanaAddressSchema,
  inputTokenMint: solanaAddressSchema,
  slippageBps: z
    .number()
    .int("slippageBps must be an integer")
    .min(10, "slippageBps must be at least 10 (0.1%)")
    .max(500, "slippageBps cannot exceed 500 (5%)")
    .optional(),
});

export async function POST(
  request: NextRequest,
): Promise<NextResponse<PayTransactionResponse | ApiErrorResponse>> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400, {
      code: "INVALID_JSON",
    });
  }

  const parsed = payTransactionRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return zodErrorResponse(parsed.error);
  }

  const { billId, participantId, payerWallet, inputTokenMint, slippageBps } =
    parsed.data;

  try {
    const bill = await prisma.bill.findUnique({
      where: { id: billId },
      include: {
        participants: {
          where: { id: participantId },
        },
      },
    });

    if (!bill) {
      return jsonError("Bill not found.", 404, { code: "BILL_NOT_FOUND" });
    }

    const participant = bill.participants[0];
    if (!participant) {
      return jsonError("Participant not found on this bill.", 404, {
        code: "PARTICIPANT_NOT_FOUND",
      });
    }

    if (participant.status === "PAID") {
      return jsonError("This participant has already paid their share.", 409, {
        code: "ALREADY_PAID",
      });
    }

    if (payerWallet === bill.hostWallet) {
      return jsonError(
        "Payer wallet cannot be the same as the Host wallet.",
        400,
        { code: "SELF_PAYMENT_NOT_ALLOWED" },
      );
    }

    const expectedUsdcStr = participant.shareUsdcAmount.toFixed(6);
    const expectedUsdcAmount = Number(expectedUsdcStr);
    const expectedUsdcAtomic = usdcDecimalToAtomicString(expectedUsdcStr);

    // Case A: Direct SPL USDC transfer
    if (inputTokenMint === SOLANA_USDC_MINT_ADDRESS) {
      const transfer = await buildDirectUsdcTransferTransaction({
        payerWallet,
        hostWallet: bill.hostWallet,
        amountUsdcAtomic: expectedUsdcAtomic,
      });

      return NextResponse.json<PayTransactionResponse>(
        {
          transactionBase64: transfer.transactionBase64,
          mode: "DIRECT_USDC",
          expectedUsdcAmount,
          expectedUsdcAtomic,
          estimatedInputAmount: expectedUsdcStr,
          estimatedInputRaw: expectedUsdcAtomic,
          maxInputAmount: expectedUsdcStr,
          inputTokenMint,
          hostUsdcAta: transfer.hostUsdcAta,
          hostAtaCreatedInTx: transfer.hostAtaCreatedInTx,
          lastValidBlockHeight: transfer.lastValidBlockHeight,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    // Case B: Pay in Any Token via Jupiter Swap API v1 (ExactOut -> Host USDC ATA)
    const ataCheck = await checkHostUsdcAta(bill.hostWallet);
    if (ataCheck.checkUnavailable) {
      return jsonError(
        "Could not verify the Host USDC account on Solana RPC right now. Please try again shortly.",
        503,
        { code: "HOST_ATA_CHECK_UNAVAILABLE" },
      );
    }

    if (!ataCheck.exists) {
      return jsonError(
        "The Host wallet has not initialized a USDC token account (ATA) yet. Ask the Host to initialize a USDC account first, or pay directly in USDC to create it automatically.",
        400,
        { code: "HOST_USDC_ATA_MISSING" },
      );
    }

    const [inputDecimals, quoteResponse] = await Promise.all([
      getTokenMintDecimals(inputTokenMint),
      getJupiterExactOutQuote({
        inputMint: inputTokenMint,
        exactOutAmountAtomic: expectedUsdcAtomic,
        slippageBps: slippageBps ?? DEFAULT_SLIPPAGE_BPS,
      }),
    ]);

    const swapTx = await buildJupiterSwapTransaction({
      quoteResponse,
      userPublicKey: payerWallet,
      destinationTokenAccount: ataCheck.hostUsdcAta,
      wrapAndUnwrapSol: inputTokenMint === SOLANA_WRAPPED_SOL_MINT_ADDRESS,
    });

    const estimatedInputAmount = formatRawAmountToDecimalString(
      quoteResponse.inAmount,
      inputDecimals,
    );
    const maxInputAmount = formatRawAmountToDecimalString(
      quoteResponse.otherAmountThreshold,
      inputDecimals,
    );

    return NextResponse.json<PayTransactionResponse>(
      {
        transactionBase64: swapTx.transactionBase64,
        mode: "JUPITER_SWAP",
        expectedUsdcAmount,
        expectedUsdcAtomic,
        estimatedInputAmount,
        estimatedInputRaw: quoteResponse.inAmount,
        maxInputAmount,
        inputTokenMint,
        hostUsdcAta: ataCheck.hostUsdcAta,
        hostAtaCreatedInTx: false,
        ...(typeof swapTx.lastValidBlockHeight === "number"
          ? { lastValidBlockHeight: swapTx.lastValidBlockHeight }
          : {}),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError("POST /api/pay/transaction", error);
  }
}
