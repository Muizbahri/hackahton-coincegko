import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { handleRouteError, zodErrorResponse } from "@/lib/api-response";
import { getUsdcFiatRates } from "@/lib/coingecko";
import {
  SOLANA_USDC_ATOMIC_MULTIPLIER,
  usdcDecimalToAtomicString,
} from "@/lib/solana";
import {
  FIAT_CURRENCIES,
  type ApiErrorResponse,
  type PricesResponse,
} from "@/types/bill";

const pricesQuerySchema = z
  .object({
    currency: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .pipe(z.enum(FIAT_CURRENCIES))
      .optional(),
    amount: z
      .string()
      .trim()
      .transform((v) => Number(v))
      .pipe(
        z
          .number()
          .finite("Amount must be a valid number")
          .positive("Amount must be greater than 0")
          .max(1_000_000, "Amount exceeds MVP limit"),
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.amount !== undefined && data.currency === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message: "currency query param is required when amount is provided",
      });
    }
  });

export async function GET(
  request: NextRequest,
): Promise<NextResponse<PricesResponse | ApiErrorResponse>> {
  const { searchParams } = request.nextUrl;
  const rawCurrency = searchParams.get("currency");
  const rawAmount = searchParams.get("amount");

  const parsed = pricesQuerySchema.safeParse({
    currency: rawCurrency && rawCurrency.trim() !== "" ? rawCurrency : undefined,
    amount: rawAmount && rawAmount.trim() !== "" ? rawAmount : undefined,
  });

  if (!parsed.success) {
    return zodErrorResponse(parsed.error);
  }

  try {
    const { rates, timestamp } = await getUsdcFiatRates();
    const { currency, amount } = parsed.data;

    const payload: PricesResponse = {
      baseToken: "USDC",
      rates,
      timestamp,
      source: "coingecko",
    };

    if (currency) {
      const rate = rates[currency];
      payload.currency = currency;
      payload.rate = rate;

      if (amount !== undefined) {
        const usdcMicro = Math.round(
          (amount / rate) * SOLANA_USDC_ATOMIC_MULTIPLIER,
        );
        const usdcDecimal = (usdcMicro / SOLANA_USDC_ATOMIC_MULTIPLIER).toFixed(6);
        payload.fiatAmount = amount;
        payload.usdcAmount = Number(usdcDecimal);
        payload.usdcAtomic = usdcDecimalToAtomicString(usdcDecimal);
      }
    }

    return NextResponse.json<PricesResponse>(payload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleRouteError("GET /api/prices", error);
  }
}
