import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  jsonError,
  zodErrorResponse,
} from "@/lib/api-response";
import {
  buildShareUrl,
  calculateBillSplit,
  createBillSchema,
  serializeBill,
} from "@/lib/bills";
import { getUsdcFiatRates } from "@/lib/coingecko";
import { prisma } from "@/lib/prisma";
import { checkHostUsdcAta } from "@/lib/solana";
import type { ApiErrorResponse, CreateBillResponse } from "@/types/bill";

export async function POST(
  request: NextRequest,
): Promise<NextResponse<CreateBillResponse | ApiErrorResponse>> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400, {
      code: "INVALID_JSON",
    });
  }

  const parsed = createBillSchema.safeParse(rawBody);
  if (!parsed.success) {
    return zodErrorResponse(parsed.error);
  }

  const input = parsed.data;

  try {
    const [ratesResult, ataCheck] = await Promise.all([
      getUsdcFiatRates(),
      checkHostUsdcAta(input.hostWallet),
    ]);

    const exchangeRate = ratesResult.rates[input.fiatCurrency];

    let split;
    try {
      split = calculateBillSplit(input, exchangeRate);
    } catch (error) {
      return jsonError(
        error instanceof Error ? error.message : "Unable to calculate bill split.",
        400,
        { code: "INVALID_SPLIT" },
      );
    }

    const createdBill = await prisma.bill.create({
      data: {
        title: input.title,
        hostName: input.hostName,
        hostWallet: input.hostWallet,
        fiatCurrency: input.fiatCurrency,
        totalFiatAmount: split.totalFiatDecimal,
        totalUsdcAmount: split.totalUsdcDecimal,
        exchangeRate: split.exchangeRateDecimal,
        participants: {
          create: split.participants.map((participant) => ({
            name: participant.name,
            shareFiatAmount: participant.shareFiatDecimal,
            shareUsdcAmount: participant.shareUsdcDecimal,
            status: "UNPAID",
          })),
        },
      },
      include: {
        participants: {
          orderBy: { id: "asc" },
        },
      },
    });

    const shareUrl = buildShareUrl(createdBill.id, request.nextUrl.origin);
    const bill = serializeBill(createdBill, {
      hostUsdcAta: ataCheck.hostUsdcAta,
      hostUsdcAtaExists: ataCheck.exists,
      shareUrl,
    });

    let warning: string | null = null;
    if (ataCheck.checkUnavailable) {
      warning =
        "Could not verify the Host USDC token account on Solana RPC right now. Ensure the Host wallet has an initialized USDC account before friends pay with non-USDC tokens.";
    } else if (!ataCheck.exists) {
      warning =
        "Host wallet does not have a USDC token account (ATA) yet. Direct USDC payments can create it automatically, while Jupiter swaps require the Host USDC ATA to exist first.";
    }

    return NextResponse.json<CreateBillResponse>(
      {
        bill,
        shareUrl,
        hostUsdcAta: ataCheck.hostUsdcAta,
        hostUsdcAtaExists: ataCheck.exists,
        ...(ataCheck.checkUnavailable ? { ataCheckUnavailable: true } : {}),
        warning,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError("POST /api/bills", error);
  }
}
