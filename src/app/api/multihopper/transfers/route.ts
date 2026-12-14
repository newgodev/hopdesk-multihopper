import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { V1CreateTransferRequest } from "@/lib/multihopper/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = resolveRequestContext(request);
    if (!ctx.apiKey) {
      return NextResponse.json({
        mode: "simulation",
        env: ctx.env,
        items: [],
        pagination: { total: 0, limit: 20, offset: 0 },
      });
    }

    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const sp = request.nextUrl.searchParams;
    const data = await clientOrErr.client.listTransfersV1({
      status: sp.get("status") || undefined,
      fromDate: sp.get("fromDate") || undefined,
      toDate: sp.get("toDate") || undefined,
      externalId: sp.get("externalId") || undefined,
      limit: sp.get("limit") ? Number(sp.get("limit")) : 25,
      offset: sp.get("offset") ? Number(sp.get("offset")) : 0,
    });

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
    const body = (await request.json()) as V1CreateTransferRequest & {
      env?: string;
    };
    const { env: bodyEnv, ...payload } = body;
    const ctx = resolveRequestContext(request, bodyEnv);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const idempotencyKey = request.headers.get("idempotency-key") || undefined;
    const transfer = await clientOrErr.client.createTransferV1(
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
