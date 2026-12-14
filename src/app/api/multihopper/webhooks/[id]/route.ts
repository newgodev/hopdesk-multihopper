import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const ctx = resolveRequestContext(request);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const idempotencyKey = request.headers.get("idempotency-key") || undefined;
    const result = await clientOrErr.client.deleteWebhook(id, idempotencyKey);
    return NextResponse.json({ mode: "live", env: ctx.env, ...result });
  } catch (error) {
    return handleApiError(error);
  }
}
