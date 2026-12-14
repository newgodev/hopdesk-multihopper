import { NextRequest, NextResponse } from "next/server";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { CustomRouteSpec } from "@/lib/multihopper/types";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      env?: string;
      name?: string;
      description?: string | null;
      route?: CustomRouteSpec;
    };
    const ctx = resolveRequestContext(request, body.env);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const template = await clientOrErr.client.updateRouteTemplate(id, {
      name: body.name,
      description: body.description,
      route: body.route,
    });

    return NextResponse.json({ mode: "live", env: ctx.env, template });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const ctx = resolveRequestContext(request);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const result = await clientOrErr.client.deleteRouteTemplate(id);
    return NextResponse.json({ mode: "live", env: ctx.env, ...result });
  } catch (error) {
    return handleApiError(error);
  }
}
