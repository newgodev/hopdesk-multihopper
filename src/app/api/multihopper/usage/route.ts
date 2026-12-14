import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";

export async function GET(request: NextRequest) {
  try {
    const ctx = resolveRequestContext(request);
    if (!ctx.apiKey) {
      return NextResponse.json({
        mode: "simulation",
        env: ctx.env,
        usage: {
          totalTransfers: 0,
          completedTransfers: 0,
          failedTransfers: 0,
          totalVolumeRaw: "0",
          totalFlatFeeEarned: 0,
          tokenFeesEarned: [],
          totalPayouts: 0,
          isTestMode: ctx.env === "devnet",
        },
      });
    }

    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const sp = request.nextUrl.searchParams;
    const usage = await clientOrErr.client.getUsage({
      fromDate: sp.get("fromDate") || undefined,
      toDate: sp.get("toDate") || undefined,
    });

    return NextResponse.json({
      mode: "live",
      env: ctx.env,
      usage,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
