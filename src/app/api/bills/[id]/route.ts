import { NextRequest, NextResponse } from "next/server";

import {
  handleRouteError,
  jsonError,
  zodErrorResponse,
} from "@/lib/api-response";
import {
  billIdParamSchema,
  buildShareUrl,
  serializeBill,
} from "@/lib/bills";
import { prisma } from "@/lib/prisma";
import { checkHostUsdcAta } from "@/lib/solana";
import type { ApiErrorResponse, GetBillResponse } from "@/types/bill";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse<GetBillResponse | ApiErrorResponse>> {
  const { id } = await context.params;

  const parsedId = billIdParamSchema.safeParse(id);
  if (!parsedId.success) {
    return zodErrorResponse(parsedId.error);
  }

  try {
    const record = await prisma.bill.findUnique({
      where: { id: parsedId.data },
      include: {
        participants: {
          orderBy: { id: "asc" },
        },
      },
    });

    if (!record) {
      return jsonError("Bill not found.", 404, { code: "BILL_NOT_FOUND" });
    }

    const ataCheck = await checkHostUsdcAta(record.hostWallet);
    const shareUrl = buildShareUrl(record.id, request.nextUrl.origin);
    const bill = serializeBill(record, {
      hostUsdcAta: ataCheck.hostUsdcAta,
      hostUsdcAtaExists: ataCheck.exists,
      shareUrl,
    });

    return NextResponse.json<GetBillResponse>(
      {
        bill,
        ...(ataCheck.checkUnavailable ? { ataCheckUnavailable: true } : {}),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return handleRouteError("GET /api/bills/[id]", error);
  }
}
