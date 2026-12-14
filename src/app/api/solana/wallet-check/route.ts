import { NextRequest, NextResponse } from "next/server";
import { parseEnvParam } from "@/lib/multihopper/client";
import { validateSolanaAddress } from "@/lib/multihopper/validation";
import { checkRewardsWalletRentExemption } from "@/lib/solana/rpc";

export async function GET(request: NextRequest) {
  const address =
    request.nextUrl.searchParams.get("address")?.trim() ||
    process.env.NEXT_PUBLIC_INTEGRATOR_REWARDS_WALLET ||
    "B8e3K3ShizxzYCzQxFuPdg35P19p5dQ6NLaiJw1hw5Ep";
  const env = parseEnvParam(request.nextUrl.searchParams.get("env"));

  const validation = validateSolanaAddress(address);
  if (!validation.valid) {
    return NextResponse.json(
      {
        error: {
          code: "MH_011",
          message: validation.error || "Invalid Solana wallet address",
        },
      },
      { status: 400 }
    );
  }

  try {
    const preflight = await checkRewardsWalletRentExemption(address, env);
    return NextResponse.json({ ok: true, preflight });
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "SOLANA_RPC_ERROR",
          message:
            error instanceof Error
              ? error.message
              : "Failed to query Solana RPC",
        },
      },
      { status: 502 }
    );
  }
}
