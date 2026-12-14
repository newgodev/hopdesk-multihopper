import {
  PROTOCOL_LIMITS,
  SOLANA_NATIVE_MINT,
  V1_FEE_SCHEDULE,
  type V1FeeTier,
} from "./constants";
import type { MultiHopperEnv, V1EstimateResponse } from "./types";

export interface LocalV1EstimateInput {
  tokenMint: string;
  amountRaw: string;
  tokenDecimals: number;
  hops: number;
  tokenPriceUsd: number;
  solPriceUsd?: number;
  destinationCount?: number;
  arrivalSeconds?: number;
  env?: MultiHopperEnv;
  isCustomRoute?: boolean;
  customRouteHopCount?: number;
  customRouteArrivalSeconds?: number;
}

export interface LocalV2EstimateInput {
  amountDeliveredRaw: string;
  tokenMint: string | null;
  tokenDecimals: number;
  tokenPriceUsd: number;
  solPriceUsd: number;
  hopCount: number;
  destinationCount: number;
  revolverFragments?: number;
  samePayerAndRefund?: boolean;
  destinationsAlreadyScreened48h?: number;
  destinationsMissingAta?: number;
  env?: MultiHopperEnv;
}

export interface LocalV2EstimateResult {
  amountDeliveredRaw: string;
  platformFeeRaw: string;
  integratorShareRaw: string;
  intermediateHops: number;
  usdValueDelivered: number;
  rampFactor: number;
  hopFeeLamports: string;
  networkFeeLamports: string;
  screeningScreens: number;
  screeningFeeLamports: string;
  paymentAmountRaw: string;
  paymentSolAmountLamports: string | null;
  totalSolFeesLamports: string;
  isNativeSol: boolean;
}

export interface ChallengeEarningsProjection {
  yourVolumeUsd: number;
  combinedVolumeUsd: number;
  qualifiesForPrize: boolean;
  shortfallToQualifyUsd: number;
  qualifyingProgressPct: number;
  integratorRevenueUsd: number;
  totalFundedPoolUsd: number;
  rankPrizesUsd: {
    first: number;
    second: number;
    third: number;
  };
  proportionalShareUsd: number;
}

const TEN_THOUSAND = 10_000n;

function pow10BigInt(exp: number): bigint {
  return 10n ** BigInt(exp);
}

/**
 * Convert a decimal token string (e.g. "125.50") to exact base-unit BigInt without float rounding bugs.
 */
export function parseTokenAmountToRaw(input: string, decimals: number): bigint {
  const cleaned = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid token amount: "${input}"`);
  }
  const [wholePart = "0", fracPart = ""] = cleaned.split(".");
  if (fracPart.length > decimals) {
    throw new Error(
      `Amount "${input}" exceeds token decimal precision (${decimals})`
    );
  }
  const paddedFrac = fracPart.padEnd(decimals, "0");
  const rawStr = `${wholePart}${paddedFrac}`.replace(/^0+(?=\d)/, "");
  return BigInt(rawStr || "0");
}

/**
 * Format a base-unit BigInt (or numeric string) into a clean human-readable decimal string.
 */
function parseRawToBigInt(raw: bigint | string | number): bigint {
  if (typeof raw === "bigint") {
    return raw;
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new Error(`Invalid raw numeric value: "${raw}"`);
    }
    return BigInt(Math.trunc(raw));
  }
  const trimmed = raw.trim();
  if (/^-?\d+$/.test(trimmed)) {
    return BigInt(trimmed);
  }
  throw new Error(`Invalid raw integer string: "${raw}"`);
}

export function formatRawTokenAmount(
  raw: bigint | string | number,
  decimals: number,
  maxFractionDigits = Math.min(decimals, 6)
): string {
  const value = parseRawToBigInt(raw);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const safeDecimals = Math.max(0, Math.trunc(decimals));
  const divisor = pow10BigInt(safeDecimals);
  const whole = abs / divisor;
  const frac = abs % divisor;

  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (safeDecimals === 0 || maxFractionDigits <= 0) {
    return `${negative ? "-" : ""}${formattedWhole}`;
  }

  const fracPadded = frac.toString().padStart(safeDecimals, "0");
  const sliced = fracPadded.slice(0, maxFractionDigits).replace(/0+$/, "");
  return `${negative ? "-" : ""}${formattedWhole}${sliced ? `.${sliced}` : ""}`;
}

function solveHopAmountForTier(
  grossRaw: bigint,
  tier: V1FeeTier,
  hops: number,
  isNativeSol: boolean
): { hopAmountRaw: bigint; percentFeeRaw: bigint; totalFlatLamports: bigint } {
  const totalFlatLamports = BigInt(tier.flatFeeLamportsPerHop) * BigInt(hops);
  const available = isNativeSol ? grossRaw - totalFlatLamports : grossRaw;
  if (available <= 0n) {
    return { hopAmountRaw: 0n, percentFeeRaw: 0n, totalFlatLamports };
  }
  const bps = BigInt(tier.percentFeeBps);
  let hopAmountRaw = (available * TEN_THOUSAND) / (TEN_THOUSAND + bps);

  // Exact integer floor matches MultiHopper's on-chain/API solver:
  // hop = floor(available * 10000 / (10000 + bps)), ensuring hop + floor(hop * bps / 10000) <= available
  const totalWith = (h: bigint) => h + (h * bps) / TEN_THOUSAND;
  while (hopAmountRaw > 0n && totalWith(hopAmountRaw) > available) {
    hopAmountRaw -= 1n;
  }

  const percentFeeRaw = (hopAmountRaw * bps) / TEN_THOUSAND;
  return { hopAmountRaw, percentFeeRaw, totalFlatLamports };
}

function computeUsdMicros(
  hopAmountRaw: bigint,
  decimals: number,
  tokenPriceUsd: number
): bigint {
  // High-precision integer computation using 1e6 USD micros scale
  const priceMicros = BigInt(Math.round(tokenPriceUsd * 1_000_000));
  return (hopAmountRaw * priceMicros) / pow10BigInt(decimals);
}

/**
 * Reproduces the exact MultiHopper v1 on-chain fee schedule and tier-boundary capping rule.
 * Used as a transparent simulation fallback when no live API key is configured, and for side-by-side comparison.
 */
export function simulateV1Estimate(
  input: LocalV1EstimateInput
): V1EstimateResponse {
  const amountRaw = BigInt(input.amountRaw);
  if (amountRaw <= 0n) {
    throw new Error("amountRaw must be greater than 0");
  }
  if (!Number.isFinite(input.tokenPriceUsd) || input.tokenPriceUsd <= 0) {
    throw new Error("tokenPriceUsd must be positive");
  }

  const isNativeSol = input.tokenMint === SOLANA_NATIVE_MINT;
  const effectiveHops = input.customRouteHopCount ?? input.hops;
  const env = input.env ?? "devnet";
  const destCount = input.destinationCount ?? null;
  const arrivalSeconds = input.customRouteArrivalSeconds ?? input.arrivalSeconds ?? 300;

  let chosenTier: V1FeeTier = V1_FEE_SCHEDULE[V1_FEE_SCHEDULE.length - 1]!;
  let chosenHop = 0n;
  let chosenPercentFee = 0n;
  let chosenFlat = 0n;
  let chosenUsdMicros = 0n;
  let cappedAtTierBoundary = false;

  for (let i = 0; i < V1_FEE_SCHEDULE.length; i++) {
    const tier = V1_FEE_SCHEDULE[i]!;
    const solved = solveHopAmountForTier(amountRaw, tier, effectiveHops, isNativeSol);
    const usdMicros = computeUsdMicros(
      solved.hopAmountRaw,
      input.tokenDecimals,
      input.tokenPriceUsd
    );

    if (tier.maxUsdInclusive === null) {
      chosenTier = tier;
      chosenHop = solved.hopAmountRaw;
      chosenPercentFee = solved.percentFeeRaw;
      chosenFlat = solved.totalFlatLamports;
      chosenUsdMicros = usdMicros;
      break;
    }

    const maxMicros = BigInt(Math.round(tier.maxUsdInclusive * 1_000_000));
    if (usdMicros <= maxMicros) {
      chosenTier = tier;
      chosenHop = solved.hopAmountRaw;
      chosenPercentFee = solved.percentFeeRaw;
      chosenFlat = solved.totalFlatLamports;
      chosenUsdMicros = usdMicros;
      break;
    }

    // Check tier-boundary gap: if next tier pushes hopAmount back <= current tier's maxUsdInclusive,
    // cap hopAmount at the top of the lower tier (cappedAtTierBoundary = true).
    const nextTier = V1_FEE_SCHEDULE[i + 1];
    if (nextTier) {
      const nextSolved = solveHopAmountForTier(
        amountRaw,
        nextTier,
        effectiveHops,
        isNativeSol
      );
      const nextUsdMicros = computeUsdMicros(
        nextSolved.hopAmountRaw,
        input.tokenDecimals,
        input.tokenPriceUsd
      );
      if (nextUsdMicros <= maxMicros) {
        const priceMicros = BigInt(Math.round(input.tokenPriceUsd * 1_000_000));
        const cappedHop =
          priceMicros > 0n
            ? (maxMicros * pow10BigInt(input.tokenDecimals)) / priceMicros
            : solved.hopAmountRaw;
        chosenTier = tier;
        chosenHop = cappedHop < solved.hopAmountRaw ? cappedHop : solved.hopAmountRaw;
        chosenPercentFee = (chosenHop * BigInt(tier.percentFeeBps)) / TEN_THOUSAND;
        chosenFlat = solved.totalFlatLamports;
        chosenUsdMicros = computeUsdMicros(
          chosenHop,
          input.tokenDecimals,
          input.tokenPriceUsd
        );
        cappedAtTierBoundary = true;
        break;
      }
    }
  }

  const integratorPercentShare = chosenPercentFee / 2n;

  // Estimate SOL rent & operational breakdown consistent with official /estimate documentation
  const routeInitRentLamports = 9_400_000 + effectiveHops * 2_002_546;
  const orchestratorRentLamports = 7_655_040 + effectiveHops * 2_000_000;
  const ataRentLamports = isNativeSol
    ? 2_428_240
    : effectiveHops * 2_039_280;
  const dispersionRentLamports =
    destCount && destCount > 0 ? destCount * 2_150_000 + 2_500_000 : 0;
  const transactionFeesLamports = (effectiveHops + 3 + (destCount ?? 0)) * 7_500;

  // Compliance screening on mainnet: 0.002 SOL per screened wallet
  // (every hop incl. recipient + sending wallet as origin & route creator + each destination;
  //  plus a second screen for any payout running > 6h after start)
  const isLatePayout = arrivalSeconds > 6 * 3600;
  const lateReScreens = isLatePayout ? (destCount && destCount > 0 ? destCount : 1) : 0;
  const walletsScreened =
    env === "mainnet"
      ? effectiveHops + 2 + (destCount ?? 0) + lateReScreens
      : 0;
  const screeningFeeLamports =
    walletsScreened * PROTOCOL_LIMITS.v1ScreeningFeePerWalletLamports;

  const totalFlatNumber = Number(chosenFlat);
  const refundableLamports =
    Math.round(routeInitRentLamports * 0.52) +
    Math.round(orchestratorRentLamports * 0.59) +
    Math.round(dispersionRentLamports * 0.85);

  // Per official v1 docs: for native SOL, amountRaw already includes percentFee + totalFlatFeeLamports.
  // For SPL tokens, totalFlatFeeLamports is a separate SOL outflow on top of rent and tx fees.
  const solUpFrontFromAmount = isNativeSol ? Number(amountRaw) : 0;
  const separateFlatFeeSolLamports = isNativeSol ? 0 : totalFlatNumber;
  const requiredSolUpFrontLamports =
    solUpFrontFromAmount +
    routeInitRentLamports +
    orchestratorRentLamports +
    ataRentLamports +
    dispersionRentLamports +
    transactionFeesLamports +
    separateFlatFeeSolLamports +
    screeningFeeLamports;

  const netCostLamports = Math.max(
    0,
    requiredSolUpFrontLamports - refundableLamports
  );

  const usdEquivalent =
    (Number(amountRaw) / 10 ** input.tokenDecimals) * input.tokenPriceUsd;

  const result: V1EstimateResponse = {
    tier: chosenTier.tier,
    tierIndex: chosenTier.tierIndex,
    percentFeeBps: chosenTier.percentFeeBps,
    percentFeeRaw: chosenPercentFee.toString(),
    flatFeeLamportsPerHop: chosenTier.flatFeeLamportsPerHop,
    flatFeeLamportsPerRoute: 0,
    totalFlatFeeLamports: totalFlatNumber,
    integratorPercentShare: integratorPercentShare.toString(),
    integratorFlatShare: 0,
    usdEquivalent: Number(usdEquivalent.toFixed(4)),
    usdValueMicros: chosenUsdMicros.toString(),
    priceSource: "simulated",
    hopAmountRaw: chosenHop.toString(),
    cappedAtTierBoundary,
    destinationCount: destCount,
    isTestMode: env === "devnet",
    tokens: {
      amountRaw: amountRaw.toString(),
      feeRaw: chosenPercentFee.toString(),
      netDeliveredRaw: chosenHop.toString(),
      decimals: input.tokenDecimals,
    },
    sol: {
      requiredSolUpFrontLamports,
      minTransferAmountLamports: 2_039_280,
      breakdown: {
        routeInitRentLamports,
        orchestratorRentLamports,
        ataRentLamports,
        transactionFeesLamports,
        priorityFeesLamports: 0,
        protocolFlatFeeLamports: totalFlatNumber,
        screeningFeeLamports,
        dispersionRentLamports,
      },
      refundableLamports,
      netCostLamports,
    },
  };

  if (input.isCustomRoute) {
    result.route = {
      hopCount: effectiveHops,
      arrivalSeconds,
    };
  }

  return result;
}

/**
 * Reproduces the exact MultiHopper Solana v2 (One-Payment) pricing model documented at:
 * https://dev-docs.multihopper.com/concepts/pricing#solana-v2-transfers-and-the-website
 */
export function simulateV2Estimate(
  input: LocalV2EstimateInput
): LocalV2EstimateResult {
  const delivered = BigInt(input.amountDeliveredRaw);
  if (delivered <= 0n) {
    throw new Error("amountDeliveredRaw must be greater than 0");
  }
  if (!Number.isFinite(input.solPriceUsd) || input.solPriceUsd <= 0) {
    throw new Error("solPriceUsd must be positive");
  }
  if (!Number.isFinite(input.tokenPriceUsd) || input.tokenPriceUsd <= 0) {
    throw new Error("tokenPriceUsd must be positive");
  }

  const isNativeSol =
    input.tokenMint === null || input.tokenMint === SOLANA_NATIVE_MINT;
  const env = input.env ?? "mainnet";
  const destCount = Math.max(1, input.destinationCount);

  // 0.5% percent fee on top of amount delivered
  const platformFee = (delivered * 50n) / TEN_THOUSAND;
  const integratorShare = platformFee / 2n;

  // Compute USD value using exact BigInt micros scale before converting to display number
  const deliveredUsdMicros = computeUsdMicros(
    delivered,
    input.tokenDecimals,
    input.tokenPriceUsd
  );
  const usdValueDelivered = Number(deliveredUsdMicros) / 1_000_000;

  // With 1 destination, the destination is the last hop -> intermediateHops = hopCount - 1.
  // With several destinations, every hop is intermediate.
  const intermediateHops =
    destCount === 1 ? Math.max(0, input.hopCount - 1) : input.hopCount;

  // Hop fee ramp: $0 up to $50; linear ramp ($50..$500); 0.002 SOL per intermediate hop at >= $500
  let rampFactor = 0;
  if (usdValueDelivered > 50) {
    rampFactor =
      usdValueDelivered >= 500 ? 1 : (usdValueDelivered - 50) / 450;
  }

  const hopFeeLamports = BigInt(
    Math.floor(
      PROTOCOL_LIMITS.v2HopFeeMaxLamports * intermediateHops * rampFactor
    )
  );

  // Network fees: 7,000 lamports * (hops + payouts + 3 lifecycle txs) + ~0.0015 SOL per missing token ATA.
  // When Revolver is enabled on a single destination, each fragment adds a payout transaction.
  const payoutTxCount =
    destCount === 1 &&
    input.revolverFragments !== undefined &&
    input.revolverFragments >= PROTOCOL_LIMITS.v2RevolverMinFragments
      ? Math.min(PROTOCOL_LIMITS.v2RevolverMaxFragments, Math.trunc(input.revolverFragments))
      : destCount;
  const baseTxCount = input.hopCount + payoutTxCount + 3;
  const missingAtaLamports = isNativeSol
    ? 0n
    : BigInt((input.destinationsMissingAta ?? 0) * 1_500_000);
  const networkFeeLamports =
    BigInt(baseTxCount * PROTOCOL_LIMITS.v2NetworkTxLamports) +
    missingAtaLamports;

  // Screening fee: $0.04 per screen in SOL at current SOL price
  const alreadyScreened = Math.min(
    destCount,
    Math.max(0, input.destinationsAlreadyScreened48h ?? 0)
  );
  const refundExtraScreen = input.samePayerAndRefund === false ? 1 : 0;
  const screens =
    env === "mainnet" ? 1 + (destCount - alreadyScreened) + refundExtraScreen : 0;

  const screeningFeeLamports =
    screens > 0
      ? BigInt(
          Math.ceil(
            ((screens * PROTOCOL_LIMITS.v2ScreeningFeeUsd) / input.solPriceUsd) *
              1_000_000_000
          )
        )
      : 0n;

  const totalSolFees = hopFeeLamports + networkFeeLamports + screeningFeeLamports;

  if (isNativeSol) {
    const paymentAmount = delivered + platformFee + totalSolFees;
    return {
      amountDeliveredRaw: delivered.toString(),
      platformFeeRaw: platformFee.toString(),
      integratorShareRaw: integratorShare.toString(),
      intermediateHops,
      usdValueDelivered,
      rampFactor,
      hopFeeLamports: hopFeeLamports.toString(),
      networkFeeLamports: networkFeeLamports.toString(),
      screeningScreens: screens,
      screeningFeeLamports: screeningFeeLamports.toString(),
      paymentAmountRaw: paymentAmount.toString(),
      paymentSolAmountLamports: null,
      totalSolFeesLamports: totalSolFees.toString(),
      isNativeSol: true,
    };
  }

  // Token transfer: token payment is delivered + 0.5%; SOL fees must be at least min new-account floor (~0.0009 SOL)
  const minTokenSolFloor = 900_000n;
  const solAmount =
    totalSolFees < minTokenSolFloor ? minTokenSolFloor : totalSolFees;
  const paymentAmount = delivered + platformFee;

  return {
    amountDeliveredRaw: delivered.toString(),
    platformFeeRaw: platformFee.toString(),
    integratorShareRaw: integratorShare.toString(),
    intermediateHops,
    usdValueDelivered,
    rampFactor,
    hopFeeLamports: hopFeeLamports.toString(),
    networkFeeLamports: networkFeeLamports.toString(),
    screeningScreens: screens,
    screeningFeeLamports: screeningFeeLamports.toString(),
    paymentAmountRaw: paymentAmount.toString(),
    paymentSolAmountLamports: solAmount.toString(),
    totalSolFeesLamports: solAmount.toString(),
    isNativeSol: false,
  };
}

/**
 * Build & Route Challenge earnings & qualification calculator matching official Superteam Earn & MultiHopper rules:
 * - Ongoing revenue share: 0.25% of full-fee volume (uncapped, independent of prize)
 * - Prize eligibility: >= $100,000 qualifying mainnet production volume
 * - Prize pool: $5,000 guaranteed base, +$1,000 per $400,000 combined volume up to $50,000 cap ($20M combined)
 * - Split: 60% / 25% / 15% (official Build & Route calculator) + proportional estimate
 */
export function calculateChallengeProjection(
  yourVolumeUsd: number,
  combinedVolumeUsd: number,
  topThreeCombinedVolumeUsd = Math.max(yourVolumeUsd * 2.5, 300_000)
): ChallengeEarningsProjection {
  const safeYour = Math.max(0, yourVolumeUsd);
  const safeCombined = Math.max(safeYour, combinedVolumeUsd);
  const qualifiesForPrize =
    safeYour >= PROTOCOL_LIMITS.challengeMinQualifyingVolumeUsd;
  const shortfallToQualifyUsd = Math.max(
    0,
    PROTOCOL_LIMITS.challengeMinQualifyingVolumeUsd - safeYour
  );
  const qualifyingProgressPct = Math.min(
    100,
    (safeYour / PROTOCOL_LIMITS.challengeMinQualifyingVolumeUsd) * 100
  );

  const integratorRevenueUsd =
    safeYour * PROTOCOL_LIMITS.integratorRevenueShareRate;

  // Pool formula: $5,000 guaranteed minimum; scales at $1,000 per $400,000 combined volume (i.e. $2M -> $5k, $20M -> $50k)
  const scaledPool = Math.floor(safeCombined / 400_000) * 1_000;
  const totalFundedPoolUsd = Math.min(50_000, Math.max(5_000, scaledPool));

  const rankPrizesUsd = {
    first: qualifiesForPrize ? totalFundedPoolUsd * 0.6 : 0,
    second: qualifiesForPrize ? totalFundedPoolUsd * 0.25 : 0,
    third: qualifiesForPrize ? totalFundedPoolUsd * 0.15 : 0,
  };

  const denom = Math.max(safeYour, topThreeCombinedVolumeUsd);
  const proportionalShareUsd =
    qualifiesForPrize && denom > 0
      ? totalFundedPoolUsd * (safeYour / denom)
      : 0;

  return {
    yourVolumeUsd: safeYour,
    combinedVolumeUsd: safeCombined,
    qualifiesForPrize,
    shortfallToQualifyUsd,
    qualifyingProgressPct,
    integratorRevenueUsd,
    totalFundedPoolUsd,
    rankPrizesUsd,
    proportionalShareUsd,
  };
}
