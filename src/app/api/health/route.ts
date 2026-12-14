import { NextResponse } from "next/server";
import { resolveServerApiKey } from "@/lib/multihopper/client";

export async function GET() {
  const hasDevnetKey = Boolean(resolveServerApiKey("devnet"));
  const hasMainnetKey = Boolean(resolveServerApiKey("mainnet"));
  const hasWebhookSecret = Boolean(process.env.MULTIHOPPER_WEBHOOK_SECRET?.trim());
  const defaultEnv =
    process.env.MULTIHOPPER_ENV === "mainnet" ? "mainnet" : "devnet";

  return NextResponse.json({
    ok: true,
    service: "hopdesk-multihopper",
    defaultEnv,
    serverKeysConfigured: {
      devnet: hasDevnetKey,
      mainnet: hasMainnetKey,
    },
    webhookSecretConfigured: hasWebhookSecret,
    rewardsWallet:
      process.env.NEXT_PUBLIC_INTEGRATOR_REWARDS_WALLET ||
      "B8e3K3ShizxzYCzQxFuPdg35P19p5dQ6NLaiJw1hw5Ep",
    timestamp: new Date().toISOString(),
  });
}
