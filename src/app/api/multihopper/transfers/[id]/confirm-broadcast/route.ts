import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { V1ConfirmBroadcastRequest } from "@/lib/multihopper/types";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as V1ConfirmBroadcastRequest;
    const ctx = resolveRequestContext(request);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const idempotencyKey = request.headers.get("idempotency-key") || undefined;
    const confirmed = await clientOrErr.client.confirmBroadcastV1(
      id,
      body,
      idempotencyKey
    );

    return NextResponse.json({ mode: "live", env: ctx.env, ...confirmed });
  } catch (error) {
    return handleApiError(error);
  }
}
