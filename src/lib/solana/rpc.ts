import { Connection, PublicKey } from "@solana/web3.js";
import type { MultiHopperEnv } from "../multihopper/types";

export function getSolanaRpcEndpoint(env: MultiHopperEnv): string {
  if (env === "mainnet") {
    return (
      process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC?.trim() ||
      "https://api.mainnet-beta.solana.com"
    );
  }
  return (
    process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC?.trim() ||
    "https://api.devnet.solana.com"
  );
}

export function getSolscanTxUrl(signature: string, env: MultiHopperEnv): string {
  const cluster = env === "devnet" ? "?cluster=devnet" : "";
  return `https://solscan.io/tx/${encodeURIComponent(signature)}${cluster}`;
}

export function getSolscanAccountUrl(
  address: string,
  env: MultiHopperEnv
): string {
  const cluster = env === "devnet" ? "?cluster=devnet" : "";
  return `https://solscan.io/account/${encodeURIComponent(address)}${cluster}`;
}

export interface RewardsWalletPreflight {
  address: string;
  env: MultiHopperEnv;
  balanceLamports: number;
  rentExemptMinLamports: number;
  isRentExemptReady: boolean;
  shortfallLamports: number;
  rpcEndpoint: string;
  checkedAt: string;
}

/**
 * Checks whether the integrator rewards wallet satisfies MultiHopper's on-chain prerequisite:
 * holding >= getMinimumBalanceForRentExemption(0) lamports so atomic fee splits do not fail with MH_091.
 */
export async function checkRewardsWalletRentExemption(
  address: string,
  env: MultiHopperEnv
): Promise<RewardsWalletPreflight> {
  const pubkey = new PublicKey(address.trim());
  const rpcEndpoint = getSolanaRpcEndpoint(env);
  const connection = new Connection(rpcEndpoint, "confirmed");

  const [balanceLamports, rentExemptMinLamports] = await Promise.all([
    connection.getBalance(pubkey, "confirmed"),
    connection.getMinimumBalanceForRentExemption(0),
  ]);

  const shortfallLamports = Math.max(0, rentExemptMinLamports - balanceLamports);

  return {
    address: pubkey.toBase58(),
    env,
    balanceLamports,
    rentExemptMinLamports,
    isRentExemptReady: balanceLamports >= rentExemptMinLamports,
    shortfallLamports,
    rpcEndpoint,
    checkedAt: new Date().toISOString(),
  };
}
