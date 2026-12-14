import { NextRequest, NextResponse } from "next/server";
import {
  MultiHopperApiError,
  MultiHopperClient,
  parseEnvParam,
  resolveServerApiKey,
} from "../multihopper/client";
import type { MultiHopperEnv } from "../multihopper/types";

export interface ResolvedRequestContext {
  env: MultiHopperEnv;
  apiKey: string | null;
  keySource: "session" | "server" | "none";
}

export class BadRequestError extends Error {
  public readonly code: string;

  constructor(message: string, code = "BAD_REQUEST") {
    super(message);
    this.name = "BadRequestError";
    this.code = code;
  }
}

export async function parseJsonObject(
  request: NextRequest
): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch (error) {
    throw new BadRequestError(
      `Malformed JSON request body: ${
        error instanceof Error ? error.message : "invalid JSON"
      }`
    );
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new BadRequestError("Request body must be a JSON object.");
  }

  return raw as Record<string, unknown>;
}

export function parseSafeIntParam(
  raw: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === null || raw.trim() === "") {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

export function resolveRequestContext(
  request: NextRequest,
  bodyEnv?: string | null
): ResolvedRequestContext {
  const queryEnv = request.nextUrl.searchParams.get("env");
  const headerEnv = request.headers.get("x-mh-env");
  const env = parseEnvParam(bodyEnv ?? queryEnv ?? headerEnv);
  const sessionKey = request.headers.get("x-mh-session-key")?.trim() || null;

  if (sessionKey) {
    return { env, apiKey: sessionKey, keySource: "session" };
  }
  const serverKey = resolveServerApiKey(env, null);
  if (serverKey) {
    return { env, apiKey: serverKey, keySource: "server" };
  }
  return { env, apiKey: null, keySource: "none" };
}

export function createClientOrError(
  ctx: ResolvedRequestContext
): { client: MultiHopperClient } | { response: NextResponse } {
  if (!ctx.apiKey) {
    return {
      response: NextResponse.json(
        {
          error: {
            code: "MH_001",
            message: `No MultiHopper ${ctx.env} API key configured. Provide a session key in API Connection or set MULTIHOPPER_${ctx.env.toUpperCase()}_API_KEY on the server.`,
            remediation:
              ctx.env === "devnet"
                ? "Mint a free devnet test key (mh_test_...) at https://devnet.multihopper.com/developer/dashboard"
                : "Mint a production key (mh_live_...) at https://multihopper.com/developer/dashboard",
          },
        },
        { status: 401 }
      ),
    };
  }

  return {
    client: new MultiHopperClient({ apiKey: ctx.apiKey, env: ctx.env }),
  };
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof BadRequestError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: 400 }
    );
  }

  if (error instanceof MultiHopperApiError) {
    const headers: Record<string, string> = {};
    if (error.retryAfterSeconds !== undefined) {
      headers["Retry-After"] = String(error.retryAfterSeconds);
    }
    return NextResponse.json(error.toJSON(), {
      status: error.status,
      headers,
    });
  }

  if (error instanceof SyntaxError) {
    return NextResponse.json(
      {
        error: {
          code: "BAD_REQUEST",
          message: `Malformed JSON request body: ${error.message}`,
        },
      },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "HOPDESK_INTERNAL",
        message:
          error instanceof Error ? error.message : "Unexpected server error",
      },
    },
    { status: 500 }
  );
}
