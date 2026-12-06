import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  handleRouteError,
  jsonError,
  zodErrorResponse,
} from "@/lib/api-response";
import { billIdParamSchema, solanaAddressSchema } from "@/lib/bills";
import { DEFAULT_SLIPPAGE_BPS, getJupiterExactOutQuote } from "@/lib/jupiter";
import { prisma } from "@/lib/prisma";
import {
  SOLANA_USDC_MINT_ADDRESS,
  checkHostUsdcAta,
  formatRawAmountToDecimalString,
  getTokenMintDecimals,
  usdcDecimalToAtomicString,
} from "@/lib/solana";
import type { ApiErrorResponse, PayQuoteResponse } from "@/types/bill";

const payQuoteRequestSchema = z.object({
  billId: billIdParamSchema,
  participantId: billIdParamSchema,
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
): Promise<NextResponse<PayQuoteResponse | ApiErrorResponse>> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400, {
      code: "INVALID_JSON",
    });
  }

  const parsed = payQuoteRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return zodErrorResponse(parsed.error);
  }

  const { billId, participantId, inputTokenMint, slippageBps } = parsed.data;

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

    const expectedUsdcStr = participant.shareUsdcAmount.toFixed(6);
    const expectedUsdcAmount = Number(expectedUsdcStr);
    const expectedUsdcAtomic = usdcDecimalToAtomicString(expectedUsdcStr);

    const ataCheck = await checkHostUsdcAta(bill.hostWallet);

    // Case A: Direct USDC transfer (1:1 exact, zero swap slippage)
    if (inputTokenMint === SOLANA_USDC_MINT_ADDRESS) {
      return NextResponse.json<PayQuoteResponse>(
        {
          mode: "DIRECT_USDC",
          inputTokenMint,
          expectedUsdcAmount,
          expectedUsdcAtomic,
          estimatedInputAmount: expectedUsdcStr,
          estimatedInputRaw: expectedUsdcAtomic,
          maxInputAmount: expectedUsdcStr,
          maxInputRaw: expectedUsdcAtomic,
          slippageBps: 0,
          priceImpactPct: null,
          hostUsdcAta: ataCheck.hostUsdcAta,
          hostUsdcAtaExists: ataCheck.exists,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    // Case B: Jupiter Swap API v1 ExactOut quote preview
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

    const appliedSlippageBps = slippageBps ?? DEFAULT_SLIPPAGE_BPS;
    const [inputDecimals, quoteResponse] = await Promise.all([
      getTokenMintDecimals(inputTokenMint),
      getJupiterExactOutQuote({
        inputMint: inputTokenMint,
        exactOutAmountAtomic: expectedUsdcAtomic,
        slippageBps: appliedSlippageBps,
      }),
    ]);

    const estimatedInputAmount = formatRawAmountToDecimalString(
      quoteResponse.inAmount,
      inputDecimals,
    );
    const maxInputAmount = formatRawAmountToDecimalString(
      quoteResponse.otherAmountThreshold,
      inputDecimals,
    );

    return NextResponse.json<PayQuoteResponse>(
      {
        mode: "JUPITER_SWAP",
        inputTokenMint,
        expectedUsdcAmount,
        expectedUsdcAtomic,
        estimatedInputAmount,
        estimatedInputRaw: quoteResponse.inAmount,
        maxInputAmount,
        maxInputRaw: quoteResponse.otherAmountThreshold,
        slippageBps: quoteResponse.slippageBps ?? appliedSlippageBps,
        priceImpactPct:
          typeof quoteResponse.priceImpactPct === "string"
            ? quoteResponse.priceImpactPct
            : null,
        hostUsdcAta: ataCheck.hostUsdcAta,
        hostUsdcAtaExists: true,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return handleRouteError("POST /api/pay/quote", error);
  }
}
