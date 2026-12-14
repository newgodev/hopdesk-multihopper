import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { CustomRouteSpec } from "@/lib/multihopper/types";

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
    const body = (await request.json()) as {
      env?: string;
      name: string;
      description?: string | null;
      route: CustomRouteSpec;
    };
    const ctx = resolveRequestContext(request, body.env);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const template = await clientOrErr.client.createRouteTemplate({
      name: body.name,
      description: body.description,
      route: body.route,
    });

    return NextResponse.json(
      { mode: "live", env: ctx.env, template },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
