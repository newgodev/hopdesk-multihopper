import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createClientOrError,
  handleApiError,
  parseJsonObject,
  parseSafeIntParam,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { V1CreateTransferRequest } from "@/lib/multihopper/types";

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

const createV1TransferSchema = z
  .object({
    env: z.enum(["mainnet", "devnet"]).optional(),
    tokenMint: z.string().min(32).max(64),
    amountRaw: z
      .string()
      .regex(/^\d+$/, "amountRaw must be an integer string")
      .refine((v) => BigInt(v) > 0n, "amountRaw must be greater than 0"),
    amountTokens: z.string().min(1).max(64),
    tokenDecimals: z.number().int().min(0).max(18).optional(),
    tokenSymbol: z.string().min(1).max(24).optional(),
    sourceOwner: z.string().min(32).max(64),
    recipientWallet: z.string().min(32).max(64).optional(),
    destinations: z
      .array(
        z.object({
          wallet: z.string().min(32).max(64),
          amountRaw: z
            .string()
            .regex(/^\d+$/)
            .refine((v) => BigInt(v) > 0n, "destination amountRaw must be > 0"),
        })
      )
      .min(1)
      .max(20)
      .optional(),
    hops: z.number().int().min(3).max(10).optional(),
    arrivalSeconds: z.number().int().min(60).max(2_592_000).optional(),
    route: z
      .object({
        hops: z.array(customHopSchema).min(2).max(10),
      })
      .strict()
      .optional(),
    routeTemplateId: z.number().int().positive().optional(),
    externalId: z
      .string()
      .regex(/^[a-zA-Z0-9._-]{1,128}$/, "Invalid externalId format")
      .optional(),
    tokenPriceUsd: z.number().positive().finite().optional(),
  })
  .superRefine((data, ctx) => {
    const hasSingle = Boolean(data.recipientWallet);
    const hasMulti = Boolean(data.destinations && data.destinations.length > 0);
    if (hasSingle === hasMulti) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recipientWallet"],
        message: "Provide exactly one of recipientWallet or destinations.",
      });
    }
    if (data.route && data.routeTemplateId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["routeTemplateId"],
        message: "Cannot specify both route and routeTemplateId.",
      });
    }
    if (
      (data.route || data.routeTemplateId !== undefined) &&
      (data.hops !== undefined || data.arrivalSeconds !== undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["hops"],
        message:
          "Cannot combine hops or arrivalSeconds with route or routeTemplateId.",
      });
    }
    if (data.destinations) {
      const sum = data.destinations.reduce(
        (acc, d) => acc + BigInt(d.amountRaw),
        0n
      );
      if (sum !== BigInt(data.amountRaw)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["destinations"],
          message: "Destination amountRaw shares must sum exactly to amountRaw.",
        });
      }
    }
  });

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
      limit: parseSafeIntParam(sp.get("limit"), 25, 1, 100),
      offset: parseSafeIntParam(sp.get("offset"), 0, 0, 100_000),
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
    const rawBody = await parseJsonObject(request);
    const bodyEnv = typeof rawBody.env === "string" ? rawBody.env : undefined;
    const ctx = resolveRequestContext(request, bodyEnv);
    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const parsed = createV1TransferSchema.safeParse(rawBody);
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
    const transfer = await clientOrErr.client.createTransferV1(
      payload as V1CreateTransferRequest,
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
