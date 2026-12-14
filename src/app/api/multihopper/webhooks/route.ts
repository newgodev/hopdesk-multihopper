import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { SUPPORTED_WEBHOOK_EVENTS } from "@/lib/multihopper/webhook";
import {
  createClientOrError,
  handleApiError,
  parseJsonObject,
  resolveRequestContext,
} from "@/lib/server/route-helpers";

const registerWebhookSchema = z.object({
  env: z.enum(["mainnet", "devnet"]).optional(),
  url: z
    .string()
    .url("Webhook URL must be a valid URL")
    .refine(
      (u) => u.startsWith("https://"),
      "MultiHopper requires an HTTPS webhook URL."
    ),
  events: z
    .array(z.enum(SUPPORTED_WEBHOOK_EVENTS))
    .min(1)
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    const ctx = resolveRequestContext(request);
    if (!ctx.apiKey) {
      return NextResponse.json({
        mode: "simulation",
        env: ctx.env,
        items: [],
      });
    }

    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const data = await clientOrErr.client.listWebhooks();
    return NextResponse.json({
      mode: "live",
      env: ctx.env,
      items: data.items ?? [],
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await parseJsonObject(request);
    const bodyEnv = typeof rawBody.env === "string" ? rawBody.env : undefined;
    const ctx = resolveRequestContext(request, bodyEnv);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const parsed = registerWebhookSchema.safeParse(rawBody);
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

    const idempotencyKey = request.headers.get("idempotency-key") || undefined;
    const webhook = await clientOrErr.client.registerWebhook(
      {
        url: parsed.data.url,
        ...(parsed.data.events ? { events: parsed.data.events } : {}),
      },
      idempotencyKey
    );

    return NextResponse.json(
      { mode: "live", env: ctx.env, webhook },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
