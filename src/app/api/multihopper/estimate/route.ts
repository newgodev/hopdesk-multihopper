import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TOKEN_PRESETS } from "@/lib/multihopper/constants";
import { simulateV1Estimate } from "@/lib/multihopper/pricing";
import { MultiHopperClient } from "@/lib/multihopper/client";
import { validateCustomRoute } from "@/lib/multihopper/validation";
import {
  handleApiError,
  parseJsonObject,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type { V1EstimateRequest } from "@/lib/multihopper/types";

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

const estimateBodySchema = z
  .object({
    env: z.enum(["mainnet", "devnet"]).optional(),
    tokenMint: z.string().min(32).max(64),
    amountRaw: z
      .string()
      .regex(/^\d+$/, "amountRaw must be a positive integer string")
      .refine((v) => BigInt(v) > 0n, "amountRaw must be greater than 0"),
    tokenDecimals: z.number().int().min(0).max(18).optional(),
    hops: z.number().int().min(3).max(10).optional(),
    destinationCount: z.number().int().min(1).max(20).optional(),
    arrivalSeconds: z.number().int().min(60).max(2_592_000).optional(),
    route: z
      .object({
        hops: z.array(customHopSchema).min(2).max(10),
      })
      .strict()
      .optional(),
    routeTemplateId: z.number().int().positive().optional(),
    tokenPriceUsd: z.number().positive().finite().optional(),
  })
  .superRefine((data, ctx) => {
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
          "Cannot combine hops or arrivalSeconds with a custom route or routeTemplateId.",
      });
    }
  });

export async function POST(request: NextRequest) {
  try {
    const rawBody = await parseJsonObject(request);
    const parsed = estimateBodySchema.safeParse(rawBody);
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

    const { env: bodyEnv, ...estimateReq } = parsed.data;
    const ctx = resolveRequestContext(request, bodyEnv);

    if (ctx.apiKey) {
      const client = new MultiHopperClient({ apiKey: ctx.apiKey, env: ctx.env });
      const data = await client.estimateTransfer(
        estimateReq as V1EstimateRequest
      );
      return NextResponse.json({
        mode: "live",
        env: ctx.env,
        estimate: data,
      });
    }

    // In transparent simulation mode, still enforce MultiHopper's MH_018 / MH_019 custom route rules
    if (estimateReq.route) {
      const hasBundleOnDevnet =
        ctx.env === "devnet" &&
        estimateReq.route.hops.some((h) => "bundle" in h);
      if (hasBundleOnDevnet) {
        return NextResponse.json(
          {
            error: {
              code: "MH_019",
              message:
                "The hop library (bundle hops) is not available on devnet. Specify explicit wallet addresses or switch to mainnet.",
            },
          },
          { status: 400 }
        );
      }

      const routeCheck = validateCustomRoute({
        hops: estimateReq.route.hops,
        mode: estimateReq.destinationCount ? "multi" : "single",
        env: ctx.env,
      });
      if (!routeCheck.valid) {
        return NextResponse.json(
          {
            error: {
              code: "MH_018",
              message: `Invalid custom route — ${routeCheck.errors.join("; ")}`,
            },
          },
          { status: 400 }
        );
      }
    }

    // Transparent offline math fallback when no API key is present
    const preset = TOKEN_PRESETS.find((t) => t.mint === estimateReq.tokenMint);
    const decimals = estimateReq.tokenDecimals ?? preset?.decimals ?? 6;
    const tokenPriceUsd =
      estimateReq.tokenPriceUsd ?? preset?.defaultPriceUsd ?? 1.0;

    const isCustomRoute = Boolean(estimateReq.route);
    const customHopCount = estimateReq.route
      ? estimateReq.destinationCount
        ? estimateReq.route.hops.length
        : estimateReq.route.hops.length + 1
      : undefined;
    const customArrival = estimateReq.route
      ? estimateReq.route.hops.reduce((sum, h) => sum + h.waitSeconds, 0)
      : undefined;

    const simulated = simulateV1Estimate({
      tokenMint: estimateReq.tokenMint,
      amountRaw: estimateReq.amountRaw,
      tokenDecimals: decimals,
      hops: estimateReq.hops ?? 3,
      tokenPriceUsd,
      destinationCount: estimateReq.destinationCount,
      arrivalSeconds: estimateReq.arrivalSeconds,
      env: ctx.env,
      isCustomRoute,
      customRouteHopCount: customHopCount,
      customRouteArrivalSeconds: customArrival,
    });

    return NextResponse.json({
      mode: "simulation",
      env: ctx.env,
      notice:
        "Calculated with MultiHopper's documented on-chain fee schedule. Connect a Devnet/Mainnet API key for live on-chain Raydium pool quotes.",
      estimate: simulated,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
