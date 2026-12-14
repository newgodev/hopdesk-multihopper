import { NextRequest, NextResponse } from "next/server";
import {
  HOP_BUNDLES,
  SIMULATION_HOP_LIBRARY_WALLETS,
} from "@/lib/multihopper/constants";
import {
  createClientOrError,
  handleApiError,
  resolveRequestContext,
} from "@/lib/server/route-helpers";
import type {
  HopBundleId,
  HopLibraryCategory,
} from "@/lib/multihopper/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = resolveRequestContext(request);
    const sp = request.nextUrl.searchParams;
    const category = sp.get("category") as HopLibraryCategory | null;
    const bundle = sp.get("bundle") as HopBundleId | null;
    const canEndRouteParam = sp.get("canEndRoute");

    if (!ctx.apiKey) {
      let wallets = [...SIMULATION_HOP_LIBRARY_WALLETS];
      if (category) {
        wallets = wallets.filter((w) => w.category === category);
      }
      if (bundle) {
        const bundleDef = HOP_BUNDLES.find((b) => b.id === bundle);
        if (bundleDef) {
          wallets = wallets.filter((w) =>
            bundleDef.categories.includes(w.category)
          );
        }
      }
      if (canEndRouteParam === "true") {
        wallets = wallets.filter((w) => w.canEndRoute);
      } else if (canEndRouteParam === "false") {
        wallets = wallets.filter((w) => !w.canEndRoute);
      }

      return NextResponse.json({
        mode: "simulation",
        env: ctx.env,
        notice:
          ctx.env === "devnet"
            ? "Note: MultiHopper's live hop library is mainnet-only (devnet returns MH_019). Preview shown for route design."
            : "Connect a live mainnet API key to load all 598 vetted hop-library wallets.",
        wallets,
        bundles: HOP_BUNDLES.map((b) => ({
          id: b.id,
          categories: b.categories,
          available:
            b.id === "mix"
              ? 598
              : b.id === "exchanges"
                ? 135
                : b.id === "kol"
                  ? 100
                  : b.id === "contracts"
                    ? 98
                    : b.id === "cex"
                      ? 74
                      : 61,
        })),
        categories: ["cex", "dex", "famous", "kol", "contracts", "other"],
      });
    }

    const clientOrErr = createClientOrError(ctx);
    if ("response" in clientOrErr) return clientOrErr.response;

    const data = await clientOrErr.client.getHopLibrary({
      category: category || undefined,
      bundle: bundle || undefined,
      canEndRoute:
        canEndRouteParam === "true"
          ? true
          : canEndRouteParam === "false"
            ? false
            : undefined,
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
