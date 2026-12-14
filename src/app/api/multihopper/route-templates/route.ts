import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createClientOrError,
  handleApiError,
  parseJsonObject,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { CustomRouteSpec } from "@/lib/multihopper/types";

const customHopSchema = z.union([
  z
    .object({
      wallet: z.string().min(32).max(64),
      waitSeconds: z.number().int().min(20).max(2_592_000),
    })
    .strict(),
  z
    .object({
      bundle: z.enum(["cex", "dex", "exchanges", "kol", "contracts", "mix"]),
      waitSeconds: z.number().int().min(20).max(2_592_000),
    })
    .strict(),
]);

const createTemplateSchema = z.object({
  env: z.enum(["mainnet", "devnet"]).optional(),
  name: z
    .string()
    .regex(
      /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,63}$/,
      "Template name must be 1–64 chars starting with a letter or digit (letters, digits, spaces, ., _, -)."
    ),
  description: z.string().max(500).nullable().optional(),
  route: z
    .object({
      hops: z.array(customHopSchema).min(2).max(10),
    })
    .strict(),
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

    const name = request.nextUrl.searchParams.get("name") || undefined;
    const raw = await clientOrErr.client.listRouteTemplates(name);
    const items = Array.isArray(raw) ? raw : raw.items ?? [];

    return NextResponse.json({
      mode: "live",
      env: ctx.env,
      items,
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

    const parsed = createTemplateSchema.safeParse(rawBody);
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

    const template = await clientOrErr.client.createRouteTemplate({
      name: parsed.data.name,
      description: parsed.data.description,
      route: parsed.data.route as CustomRouteSpec,
    });

    return NextResponse.json(
      { mode: "live", env: ctx.env, template },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
