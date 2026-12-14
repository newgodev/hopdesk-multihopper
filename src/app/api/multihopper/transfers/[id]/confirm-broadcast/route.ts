import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createClientOrError,
  handleApiError,
  parseJsonObject,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { V1ConfirmBroadcastRequest } from "@/lib/multihopper/types";

const confirmBroadcastSchema = z.object({
  env: z.enum(["mainnet", "devnet"]).optional(),
  routeInitSignatures: z.array(z.string().min(1)),
  keeperFundingSignature: z.string().min(1).optional(),
  orchestratorInitSignature: z.string().min(1).optional(),
  sessionInitSignatures: z.array(z.string().min(1)).optional(),
  dispersionInitSignatures: z.array(z.string().min(1)).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const rawBody = await parseJsonObject(request);
    const bodyEnv = typeof rawBody.env === "string" ? rawBody.env : undefined;
    const ctx = resolveRequestContext(request, bodyEnv);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const parsed = confirmBroadcastSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "BAD_REQUEST",
            message: parsed.error.issues
              .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
              .join("; "),
          },
        },
        { status: 400 }
      );
    }

    const { env: _unusedEnv, ...payload } = parsed.data;
    void _unusedEnv;

    const idempotencyKey = request.headers.get("idempotency-key") || undefined;
    const confirmed = await clientOrErr.client.confirmBroadcastV1(
      id,
      payload as V1ConfirmBroadcastRequest,
      idempotencyKey
    );

    return NextResponse.json({ mode: "live", env: ctx.env, ...confirmed });
  } catch (error) {
    return handleApiError(error);
  }
}
