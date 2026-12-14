import type {
  HopBundleId,
  HopLibraryCategory,
  HopLibraryWallet,
  MultiHopperEnv,
  TokenPreset,
} from "./types";

export const MULTIHOPPER_ORIGINS: Record<MultiHopperEnv, string> = {
  mainnet: "https://multihopper.com",
  devnet: "https://devnet.multihopper.com",
};

export const MULTIHOPPER_DASHBOARDS: Record<MultiHopperEnv, string> = {
  mainnet: "https://multihopper.com/developer/dashboard",
  devnet: "https://devnet.multihopper.com/developer/dashboard",
};

export const SOLANA_NATIVE_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MAINNET_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MAINNET_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const JUP_MAINNET_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
export const BONK_MAINNET_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

export const MULTIHOPPER_PROGRAMS = {
  orchestrator: "4TPCmR2uN3hDM1FbTsf7ZtFXwXGSz4u1Kxv5YHj6eruX",
  systemProgram: "11111111111111111111111111111111",
  tokenProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  token2022Program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  associatedTokenProgram: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
} as const;

export const TOKEN_PRESETS: TokenPreset[] = [
  {
    symbol: "USDC",
    name: "USD Coin",
    mint: USDC_MAINNET_MINT,
    decimals: 6,
    defaultPriceUsd: 1.0,
    isNativeSol: false,
  },
  {
    symbol: "SOL",
    name: "Solana",
    mint: SOLANA_NATIVE_MINT,
    decimals: 9,
    defaultPriceUsd: 140.0,
    isNativeSol: true,
  },
  {
    symbol: "USDT",
    name: "Tether USD",
    mint: USDT_MAINNET_MINT,
    decimals: 6,
    defaultPriceUsd: 1.0,
    isNativeSol: false,
  },
  {
    symbol: "JUP",
    name: "Jupiter",
    mint: JUP_MAINNET_MINT,
    decimals: 6,
    defaultPriceUsd: 0.85,
    isNativeSol: false,
  },
];

/**
 * Official MultiHopper v1 on-chain fee schedule (live on mainnet & devnet since 2026-09-28).
 * Source: https://dev-docs.multihopper.com/concepts/pricing
 */
export interface V1FeeTier {
  tierIndex: number;
  tier: string;
  maxUsdInclusive: number | null; // null = unbounded (above $500)
  flatFeeLamportsPerHop: number;
  percentFeeBps: number;
}

export const V1_FEE_SCHEDULE: readonly V1FeeTier[] = [
  { tierIndex: 0, tier: "tier_0", maxUsdInclusive: 50.0, flatFeeLamportsPerHop: 0, percentFeeBps: 50 },
  { tierIndex: 1, tier: "tier_1", maxUsdInclusive: 106.25, flatFeeLamportsPerHop: 125_000, percentFeeBps: 50 },
  { tierIndex: 2, tier: "tier_2", maxUsdInclusive: 162.5, flatFeeLamportsPerHop: 375_000, percentFeeBps: 50 },
  { tierIndex: 3, tier: "tier_3", maxUsdInclusive: 218.75, flatFeeLamportsPerHop: 625_000, percentFeeBps: 50 },
  { tierIndex: 4, tier: "tier_4", maxUsdInclusive: 275.0, flatFeeLamportsPerHop: 875_000, percentFeeBps: 50 },
  { tierIndex: 5, tier: "tier_5", maxUsdInclusive: 331.25, flatFeeLamportsPerHop: 1_125_000, percentFeeBps: 50 },
  { tierIndex: 6, tier: "tier_6", maxUsdInclusive: 387.5, flatFeeLamportsPerHop: 1_375_000, percentFeeBps: 50 },
  { tierIndex: 7, tier: "tier_7", maxUsdInclusive: 443.75, flatFeeLamportsPerHop: 1_625_000, percentFeeBps: 50 },
  { tierIndex: 8, tier: "tier_8", maxUsdInclusive: 500.0, flatFeeLamportsPerHop: 1_875_000, percentFeeBps: 50 },
  { tierIndex: 9, tier: "tier_9", maxUsdInclusive: null, flatFeeLamportsPerHop: 2_000_000, percentFeeBps: 50 },
] as const;

export const PROTOCOL_LIMITS = {
  v1MinHops: 3,
  v1MaxHops: 10,
  v1MinCustomHopsSingle: 2,
  v1MaxCustomHopsSingle: 9,
  v1MinCustomHopsMulti: 3,
  v1MaxCustomHopsMulti: 10,
  v1MaxDestinations: 20,
  v2MinHops: 1,
  v2MaxHops: 10,
  v2MaxDestinations: 255,
  v2RevolverMinFragments: 2,
  v2RevolverMaxFragments: 32,
  minWaitSeconds: 20,
  minArrivalSeconds: 60,
  maxArrivalSeconds: 2_592_000, // 30 days
  v1ScreeningFeePerWalletLamports: 2_000_000, // 0.002 SOL on mainnet
  v2ScreeningFeeUsd: 0.04,
  v2HopFeeMaxLamports: 2_000_000, // 0.002 SOL per intermediate hop above $500
  v2NetworkTxLamports: 7_000,
  solRentExemptFallbackLamports: 890_880,
  challengeMinQualifyingVolumeUsd: 100_000,
  integratorRevenueShareRate: 0.0025, // 0.25% (half of 0.50%)
  platformFullFeeRate: 0.005, // 0.50%
} as const;

export const HOP_BUNDLES: Array<{
  id: HopBundleId;
  label: string;
  description: string;
  categories: HopLibraryCategory[];
  canEndMultiDest: boolean;
}> = [
  {
    id: "cex",
    label: "CEX Hot Wallets",
    description: "Vetted centralized-exchange hot wallets (prescreened).",
    categories: ["cex"],
    canEndMultiDest: true,
  },
  {
    id: "dex",
    label: "DEX Liquidity Accounts",
    description: "High-activity Solana DEX routing accounts.",
    categories: ["dex"],
    canEndMultiDest: true,
  },
  {
    id: "exchanges",
    label: "All Exchanges (CEX + DEX)",
    description: "Combined pool of exchange and DEX wallets.",
    categories: ["cex", "dex"],
    canEndMultiDest: true,
  },
  {
    id: "kol",
    label: "Active Traders & KOLs",
    description: "High-velocity active trader wallets from the hop library.",
    categories: ["kol"],
    canEndMultiDest: true,
  },
  {
    id: "contracts",
    label: "Smart Contracts (Middle Only)",
    description: "Program/PDA middle hops. Cannot end multi-destination routes.",
    categories: ["contracts"],
    canEndMultiDest: false,
  },
  {
    id: "mix",
    label: "Full Mix (All Categories)",
    description: "Draws across all 6 vetted categories.",
    categories: ["cex", "dex", "famous", "kol", "contracts", "other"],
    canEndMultiDest: true,
  },
];

/**
 * Sample mainnet library preview shown ONLY when no live API key is connected.
 * Addresses are explicitly labeled as simulation preview entries.
 */
export const SIMULATION_HOP_LIBRARY_WALLETS: HopLibraryWallet[] = [
  {
    address: "64CuV85HHCydAwxQMoXwZ9HXoyw5qE65NkiJxCtuFErF",
    label: "OKX Hot Wallet 10",
    category: "cex",
    canEndRoute: true,
  },
  {
    address: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9",
    label: "Binance Hot Wallet 2",
    category: "cex",
    canEndRoute: true,
  },
  {
    address: "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS",
    label: "Coinbase Prime Custody",
    category: "cex",
    canEndRoute: true,
  },
  {
    address: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1",
    label: "Raydium Authority V4",
    category: "dex",
    canEndRoute: false,
  },
  {
    address: "DQTf1yf1YM4B48PqJyQ53SEWGDM6ib4YBV7P3wm2MCxj",
    label: "Active Solana Trader",
    category: "kol",
    canEndRoute: true,
  },
  {
    address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    label: "Jupiter Aggregator v6",
    category: "contracts",
    canEndRoute: false,
  },
];

export const MULTIHOPPER_ERROR_CATALOG: Record<
  string,
  { title: string; remediation: string; retryable: boolean }
> = {
  MH_001: {
    title: "Invalid or missing API key",
    remediation:
      "Mint a devnet key at devnet.multihopper.com/developer/dashboard or a mainnet key at multihopper.com/developer/dashboard and configure it for the matching cluster.",
    retryable: false,
  },
  MH_002: {
    title: "API key revoked",
    remediation: "Generate a fresh API key in the MultiHopper developer dashboard.",
    retryable: false,
  },
  MH_003: {
    title: "Integration suspended",
    remediation: "Contact the MultiHopper team in the Builder Portal.",
    retryable: false,
  },
  MH_004: {
    title: "Rate limit exceeded",
    remediation: "Respect the Retry-After header and back off before retrying.",
    retryable: true,
  },
  MH_010: {
    title: "Unsupported token mint or missing pricing context",
    remediation: "Use SOL, USDC, USDT, or a token with active Raydium/oracle liquidity.",
    retryable: false,
  },
  MH_011: {
    title: "Invalid wallet address",
    remediation: "Check that every sender, recipient, and hop address is valid Solana Base58.",
    retryable: false,
  },
  MH_012: {
    title: "Amount below minimum",
    remediation: "Increase the transfer amount above the protocol minimum.",
    retryable: false,
  },
  MH_013: {
    title: "Hops out of range (3–10)",
    remediation: "Choose between 3 and 10 hops for v1 routes (or 1–10 for v2).",
    retryable: false,
  },
  MH_014: {
    title: "Arrival time below minimum for hop count",
    remediation: "Increase arrivalSeconds (at least 60s and sufficient spacing per hop).",
    retryable: false,
  },
  MH_016: {
    title: "Amount does not cover the fee",
    remediation: "Increase principal so net delivered hop amount is strictly positive.",
    retryable: false,
  },
  MH_017: {
    title: "Destinations cannot be paid",
    remediation:
      "Ensure each SOL destination receives at least the rent-exempt minimum after fees, or verify SPL multi-destination support on this cluster.",
    retryable: false,
  },
  MH_018: {
    title: "Invalid custom route",
    remediation: "Inspect the returned route.hops[i] violations and fix duplicate/reserved/end-hop rules.",
    retryable: false,
  },
  MH_019: {
    title: "Hop library unavailable on devnet",
    remediation: "Switch to mainnet for bundle hops, or specify explicit custom wallet addresses on devnet.",
    retryable: false,
  },
  MH_020: {
    title: "Bundle exhausted",
    remediation: "Pick a broader bundle (e.g. mix or exchanges) or reduce duplicate bundle draws.",
    retryable: false,
  },
  MH_033: {
    title: "Duplicate externalId with different parameters",
    remediation: "Generate a fresh externalId for a new transfer configuration.",
    retryable: false,
  },
  MH_035: {
    title: "Transfer state does not permit this action",
    remediation: "Poll GET /transfers/{id}; finished or expired transfers cannot be re-prepared.",
    retryable: false,
  },
  MH_039: {
    title: "Keeper funding signature missing",
    remediation: "Broadcast keeperFundingTx first and submit keeperFundingSignature.",
    retryable: false,
  },
  MH_040: {
    title: "Quote stale — on-chain fee tier shifted",
    remediation: "Create a new transfer to re-quote against the latest on-chain pool price.",
    retryable: true,
  },
  MH_041: {
    title: "Multi-destination exit binding incomplete",
    remediation: "Re-call /prepare, broadcast remaining dispersionInitTxs, and confirm again.",
    retryable: true,
  },
  MH_070: {
    title: "Missing or invalid Idempotency-Key",
    remediation: "Include an 8–64 char UUID Idempotency-Key header on every POST/PATCH/DELETE.",
    retryable: false,
  },
  MH_071: {
    title: "Idempotency-Key reused with different body",
    remediation: "Mint a fresh UUID Idempotency-Key for modified payloads.",
    retryable: false,
  },
  MH_091: {
    title: "Service unavailable or rewards wallet not rent-exempt",
    remediation:
      "Verify your registered rewards wallet holds at least getMinimumBalanceForRentExemption(0) lamports on chain, or retry shortly.",
    retryable: true,
  },
  MH_110: {
    title: "Denied by TRM compliance screening",
    remediation: "The route was blocked by on-chain compliance screening; principal is refunded automatically.",
    retryable: false,
  },
  MH_114: {
    title: "Compliance screening temporarily unavailable",
    remediation: "Wait a few seconds and retry creating the transfer.",
    retryable: true,
  },
  MH_120: {
    title: "Solana v2 one-payment not enabled on this environment",
    remediation: "Switch to v1 Programmable Route mode or check cluster support.",
    retryable: false,
  },
  MH_122: {
    title: "Invalid v2 transfer request or unpriced token",
    remediation: "Verify token mint extensions (no transfer fee/hook/permanent delegate), amounts sum, and addresses.",
    retryable: false,
  },
};
