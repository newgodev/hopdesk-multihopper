import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { V2CreateTransferRequest } from "@/lib/multihopper/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = resolveRequestContext(request);
    if (!ctx.apiKey) {
      return NextResponse.json({
        mode: "simulation",
        env: ctx.env,
        transfers: [],
      });
    }

    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const limitParam = request.nextUrl.searchParams.get("limit");
    const limit = limitParam ? Math.min(100, Math.max(1, Number(limitParam))) : 20;
    const data = await clientOrErr.client.listTransfersV2(limit);

    return NextResponse.json({
      mode: "live",
      env: ctx.env,
      ...data,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as V2CreateTransferRequest & {
      env?: string;
    };
    const { env: bodyEnv, ...payload } = body;
    const ctx = resolveRequestContext(request, bodyEnv);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const idempotencyKey = request.headers.get("idempotency-key") || undefined;
    const transfer = await clientOrErr.client.createTransferV2(
      payload,
      idempotencyKey
    );

    return NextResponse.json(
      { mode: "live", env: ctx.env, transfer },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
