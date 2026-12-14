import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const ctx = resolveRequestContext(request);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const transfer = await clientOrErr.client.getTransferV1(id);
    return NextResponse.json({ mode: "live", env: ctx.env, transfer });
  } catch (error) {
    return handleApiError(error);
  }
}
