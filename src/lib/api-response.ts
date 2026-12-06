import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import type { ZodError } from "zod";

import { CoinGeckoError } from "@/lib/coingecko";
import { JupiterError } from "@/lib/jupiter";
import { SolanaPaymentError, SolanaRpcError } from "@/lib/solana";
import type { ApiErrorResponse } from "@/types/bill";

export function jsonError(
  error: string,
  status: number,
  options?: {
    code?: string;
    details?: Record<string, string[]>;
  },
): NextResponse<ApiErrorResponse> {
  const payload: ApiErrorResponse = {
    error,
    ...(options?.code ? { code: options.code } : {}),
    ...(options?.details ? { details: options.details } : {}),
  };
  return NextResponse.json(payload, { status });
}

export function zodErrorResponse(
  zodError: ZodError,
): NextResponse<ApiErrorResponse> {
  const details: Record<string, string[]> = {};

  for (const issue of zodError.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    if (!details[key]) {
      details[key] = [];
    }
    details[key].push(issue.message);
  }

  return jsonError("Validation failed", 400, {
    code: "VALIDATION_ERROR",
    details,
  });
}

export function handleRouteError(
  context: string,
  error: unknown,
): NextResponse<ApiErrorResponse> {
  if (
    error instanceof CoinGeckoError ||
    error instanceof JupiterError ||
    error instanceof SolanaPaymentError ||
    error instanceof SolanaRpcError
  ) {
    if (error.statusCode >= 500) {
      console.error(`[${context}] ${error.name} (${error.code}):`, error.message);
    }
    return jsonError(error.message, error.statusCode, { code: error.code });
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    console.error(
      `[${context}] Database initialization error:`,
      error.errorCode ?? error.name,
    );
    return jsonError(
      "Database service is currently unavailable. Please try again shortly.",
      503,
      { code: "DATABASE_UNAVAILABLE" },
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    console.error(`[${context}] Prisma request error:`, error.code);
    if (error.code === "P2002") {
      return jsonError("Duplicate record conflict.", 409, {
        code: "CONFLICT",
      });
    }
    if (error.code === "P2025") {
      return jsonError("Requested record was not found.", 404, {
        code: "NOT_FOUND",
      });
    }
    return jsonError("Database operation failed.", 500, {
      code: "DATABASE_ERROR",
    });
  }

  console.error(
    `[${context}] Unexpected error:`,
    error instanceof Error ? error.message : "Unknown error",
  );
  return jsonError("An unexpected server error occurred.", 500, {
    code: "INTERNAL_ERROR",
  });
}
