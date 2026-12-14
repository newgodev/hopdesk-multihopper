import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getRecentWebhookEvents,
  recordWebhookEvent,
  verifyMultiHopperSignature,
} from "@/lib/multihopper/webhook";

export async function GET() {
  return NextResponse.json({
    ok: true,
    secretConfigured: Boolean(process.env.MULTIHOPPER_WEBHOOK_SECRET?.trim()),
    events: getRecentWebhookEvents(),
  });
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-multihopper-signature");
    const serverSecret = process.env.MULTIHOPPER_WEBHOOK_SECRET?.trim() || null;

    // Allow local interactive testing ONLY if no server secret is set AND caller explicitly sends x-hopdesk-test-secret
    const testSecret = !serverSecret
      ? request.headers.get("x-hopdesk-test-secret")?.trim() || null
      : null;
    const effectiveSecret = serverSecret ?? testSecret;
    const source: "server_verified" | "local_sandbox" = serverSecret
      ? "server_verified"
      : "local_sandbox";

    if (!effectiveSecret) {
      return NextResponse.json(
        {
          error: {
            code: "WEBHOOK_SECRET_NOT_CONFIGURED",
            message:
              "Set MULTIHOPPER_WEBHOOK_SECRET on the server to verify live MultiHopper webhook deliveries.",
          },
        },
        { status: 503 }
      );
    }

    const isValid = verifyMultiHopperSignature(
      rawBody,
      signature,
      effectiveSecret
    );

    if (!isValid) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_SIGNATURE",
            message:
              "x-multihopper-signature HMAC-SHA256 verification failed.",
          },
        },
        { status: 401 }
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_JSON",
            message: "Webhook body must be valid JSON.",
          },
        },
        { status: 400 }
      );
    }

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_JSON",
            message: "Webhook body must be a JSON object.",
          },
        },
        { status: 400 }
      );
    }

    const payload = parsed as Record<string, unknown>;
    const eventName =
      typeof payload.event === "string"
        ? payload.event
        : typeof payload.type === "string"
          ? payload.type
          : typeof payload.status === "string"
            ? `solana_transfer.${payload.status}`
            : "unknown";

    const record = {
      id: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      event: eventName,
      signatureValid: true,
      source,
      payload,
    };
    recordWebhookEvent(record);

    return NextResponse.json({
      received: true,
      id: record.id,
      event: eventName,
      source,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "HOPDESK_INTERNAL",
          message:
            error instanceof Error
              ? error.message
              : "Unexpected webhook processing error",
        },
      },
      { status: 500 }
    );
  }
}
