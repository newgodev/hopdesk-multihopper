import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createClientOrError,
  handleApiError,
  parseJsonObject,
  parseSafeIntParam,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { V2CreateTransferRequest } from "@/lib/multihopper/types";

const createV2TransferSchema = z
  .object({
    env: z.enum(["mainnet", "devnet"]).optional(),
    payer: z.string().min(32).max(64).optional(),
    refundAddress: z.string().min(32).max(64).optional(),
    amount: z
      .string()
      .regex(/^\d+$/, "amount must be an integer string")
      .refine((v) => BigInt(v) > 0n, "amount must be greater than 0"),
    tokenMint: z.string().min(32).max(64).optional(),
    destination: z.string().min(32).max(64).optional(),
    destinations: z
      .array(
        z.object({
          address: z.string().min(32).max(64),
          amount: z
            .string()
            .regex(/^\d+$/)
            .refine((v) => BigInt(v) > 0n, "destination amount must be > 0"),
        })
      )
      .min(1)
      .max(255)
      .optional(),
    hopCount: z.number().int().min(1).max(10).optional(),
    arrivalTime: z.string().datetime().optional(),
    revolver: z
      .object({
        fragments: z.number().int().min(2).max(32),
        minGapSeconds: z.number().int().min(10),
        maxGapSeconds: z.number().int().min(10),
      })
      .refine((r) => r.maxGapSeconds >= r.minGapSeconds, {
        message: "revolver.maxGapSeconds must be >= minGapSeconds",
      })
      .optional(),
    referenceId: z.string().max(128).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.refundAddress && !data.payer) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["refundAddress"],
        message: "refundAddress is required when payer is omitted.",
      });
    }
    const hasSingle = Boolean(data.destination);
    const hasMulti = Boolean(data.destinations && data.destinations.length > 0);
    if (hasSingle === hasMulti) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["destination"],
        message: "Provide exactly one of destination or destinations.",
      });
    }
    if (data.revolver && hasMulti) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["revolver"],
        message: "Revolver fragmented delivery applies only to a single destination.",
      });
    }
    if (data.destinations) {
      const sum = data.destinations.reduce(
        (acc, d) => acc + BigInt(d.amount),
        0n
      );
      if (sum !== BigInt(data.amount)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["destinations"],
          message: "Destination amounts must sum exactly to amount.",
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
        transfers: [],
      });
    }

    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const limit = parseSafeIntParam(
      request.nextUrl.searchParams.get("limit"),
      20,
      1,
      100
    );
    const data = await clientOrErr.client.listTransfersV2(limit);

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

    const parsed = createV2TransferSchema.safeParse(rawBody);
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
    const transfer = await clientOrErr.client.createTransferV2(
      payload as V2CreateTransferRequest,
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
