import { describe, expect, it } from "vitest";
import {
  SOLANA_NATIVE_MINT,
  USDC_MAINNET_MINT,
} from "@/lib/multihopper/constants";
import {
  calculateChallengeProjection,
  formatRawTokenAmount,
  parseTokenAmountToRaw,
  simulateV1Estimate,
  simulateV2Estimate,
} from "@/lib/multihopper/pricing";

describe("Token BigInt parsing and formatting", () => {
  it("parses exact decimal amounts without floating point drift", () => {
    expect(parseTokenAmountToRaw("1", 9)).toBe(1_000_000_000n);
    expect(parseTokenAmountToRaw("0.000001", 6)).toBe(1n);
    expect(parseTokenAmountToRaw("100,000.25", 6)).toBe(100_000_250_000n);
    expect(parseTokenAmountToRaw("2500", 6)).toBe(2_500_000_000n);
  });

  it("rejects excessive decimal precision and malformed inputs", () => {
    expect(() => parseTokenAmountToRaw("1.1234567", 6)).toThrow(/precision/i);
    expect(() => parseTokenAmountToRaw("-10", 6)).toThrow(/invalid/i);
    expect(() => parseTokenAmountToRaw("abc", 6)).toThrow(/invalid/i);
  });

  it("formats raw amounts cleanly including > MAX_SAFE_INTEGER BigInt strings", () => {
    expect(formatRawTokenAmount("993905472", 9, 6)).toBe("0.993905");
    expect(formatRawTokenAmount("2500000000", 6)).toBe("2,500");
    expect(formatRawTokenAmount(0n, 6)).toBe("0");
    // Exceeds Number.MAX_SAFE_INTEGER (9,007,199,254,740,991) without losing low digits
    expect(formatRawTokenAmount("123456789012345678901", 9, 9)).toBe(
      "123,456,789,012.345678901"
    );
    expect(() => formatRawTokenAmount("not-a-number", 6)).toThrow(/invalid/i);
  });
});

describe("MultiHopper v1 pricing engine (official worked example & boundaries)", () => {
  it("reproduces the official 1 SOL @ $120, 3 hops worked example to the exact lamport", () => {
    // Source: https://dev-docs.multihopper.com/concepts/pricing#worked-example-1
    const est = simulateV1Estimate({
      tokenMint: SOLANA_NATIVE_MINT,
      amountRaw: "1000000000",
      tokenDecimals: 9,
      hops: 3,
      tokenPriceUsd: 120,
      env: "devnet",
    });

    expect(est.tier).toBe("tier_2");
    expect(est.tierIndex).toBe(2);
    expect(est.percentFeeBps).toBe(50);
    expect(est.flatFeeLamportsPerHop).toBe(375_000);
    expect(est.totalFlatFeeLamports).toBe(1_125_000);
    expect(est.hopAmountRaw).toBe("993905472");
    expect(est.percentFeeRaw).toBe("4969527");
    expect(est.integratorPercentShare).toBe("2484763");
    expect(est.integratorFlatShare).toBe(0);
    expect(est.usdValueMicros).toBe("119268656");
    expect(est.cappedAtTierBoundary).toBe(false);
  });

  it("charges zero per-hop fee at or below $50 (tier_0)", () => {
    const est = simulateV1Estimate({
      tokenMint: USDC_MAINNET_MINT,
      amountRaw: "40000000", // 40 USDC
      tokenDecimals: 6,
      hops: 5,
      tokenPriceUsd: 1,
      env: "mainnet",
    });

    expect(est.tier).toBe("tier_0");
    expect(est.flatFeeLamportsPerHop).toBe(0);
    expect(est.totalFlatFeeLamports).toBe(0);
    expect(est.sol.breakdown.screeningFeeLamports).toBeGreaterThan(0);
  });

  it("applies tier_9 (0.002 SOL/hop) above $500 and splits 0.25% to integrator", () => {
    const est = simulateV1Estimate({
      tokenMint: USDC_MAINNET_MINT,
      amountRaw: "10000000000", // $10,000 USDC
      tokenDecimals: 6,
      hops: 4,
      tokenPriceUsd: 1,
      env: "mainnet",
      destinationCount: 3,
    });

    expect(est.tier).toBe("tier_9");
    expect(est.flatFeeLamportsPerHop).toBe(2_000_000);
    expect(est.totalFlatFeeLamports).toBe(8_000_000);
    expect(est.sol.breakdown.dispersionRentLamports).toBeGreaterThan(0);
    // Integrator share = floor(percentFee / 2)
    expect(BigInt(est.integratorPercentShare)).toBe(
      BigInt(est.percentFeeRaw) / 2n
    );
  });

  it("handles tier-boundary gap capping cleanly without overspending gross amount", () => {
    // 0.4187 SOL @ $120 = $50.244 gross -> tier 0 hop = ~$50.00+; tier 1 flat fee pushes hop below $50
    const est = simulateV1Estimate({
      tokenMint: SOLANA_NATIVE_MINT,
      amountRaw: "418800000",
      tokenDecimals: 9,
      hops: 3,
      tokenPriceUsd: 120,
      env: "devnet",
    });

    expect(est.cappedAtTierBoundary).toBe(true);
    expect(est.tier).toBe("tier_0");
    const spent =
      BigInt(est.hopAmountRaw) +
      BigInt(est.percentFeeRaw) +
      BigInt(est.totalFlatFeeLamports);
    expect(spent <= 418_800_000n).toBe(true);
  });

  it("does not double-count protocolFlatFeeLamports in native SOL upfront total and adds >6h single-recipient re-screening on mainnet", () => {
    const shortSol = simulateV1Estimate({
      tokenMint: SOLANA_NATIVE_MINT,
      amountRaw: "1000000000",
      tokenDecimals: 9,
      hops: 3,
      tokenPriceUsd: 120,
      arrivalSeconds: 300,
      env: "mainnet",
    });
    const b = shortSol.sol.breakdown;
    // Native SOL: amountRaw already covers totalFlatFeeLamports
    expect(shortSol.sol.requiredSolUpFrontLamports).toBe(
      1_000_000_000 +
        b.routeInitRentLamports +
        b.orchestratorRentLamports +
        b.ataRentLamports +
        b.dispersionRentLamports +
        b.transactionFeesLamports +
        b.screeningFeeLamports
    );

    const lateSol = simulateV1Estimate({
      tokenMint: SOLANA_NATIVE_MINT,
      amountRaw: "1000000000",
      tokenDecimals: 9,
      hops: 3,
      tokenPriceUsd: 120,
      arrivalSeconds: 8 * 3600,
      env: "mainnet",
    });
    // Single-recipient > 6h triggers 1 additional payout re-screen (0.002 SOL)
    expect(lateSol.sol.breakdown.screeningFeeLamports).toBe(
      shortSol.sol.breakdown.screeningFeeLamports + 2_000_000
    );
  });
});

describe("MultiHopper Solana v2 One-Payment pricing engine", () => {
  it("reproduces the official 2 SOL @ $60 ($120), 3 hops worked example to the exact lamport", () => {
    // Source: https://dev-docs.multihopper.com/concepts/pricing#worked-example
    const est = simulateV2Estimate({
      amountDeliveredRaw: "2000000000",
      tokenMint: null,
      tokenDecimals: 9,
      tokenPriceUsd: 60,
      solPriceUsd: 60,
      hopCount: 3,
      destinationCount: 1,
      samePayerAndRefund: true,
      env: "mainnet",
    });

    expect(est.platformFeeRaw).toBe("10000000");
    expect(est.integratorShareRaw).toBe("5000000");
    expect(est.intermediateHops).toBe(2);
    expect(est.hopFeeLamports).toBe("622222");
    expect(est.networkFeeLamports).toBe("49000");
    expect(est.screeningScreens).toBe(2);
    expect(est.screeningFeeLamports).toBe("1333334");
    expect(est.paymentAmountRaw).toBe("2012004556");
    expect(est.paymentSolAmountLamports).toBeNull();
  });

  it("separates token payment and SOL fees for SPL tokens and applies 48h screening discount", () => {
    const est = simulateV2Estimate({
      amountDeliveredRaw: "1000000000", // 1,000 USDC
      tokenMint: USDC_MAINNET_MINT,
      tokenDecimals: 6,
      tokenPriceUsd: 1,
      solPriceUsd: 100,
      hopCount: 3,
      destinationCount: 5,
      samePayerAndRefund: false,
      destinationsAlreadyScreened48h: 2,
      env: "mainnet",
    });

    // 1 payer + (5 - 2) unscreened destinations + 1 separate refund address = 5 screens
    expect(est.screeningScreens).toBe(5);
    // Multi-dest: all 3 hops are intermediate; >= $500 => full ramp (1.0)
    expect(est.intermediateHops).toBe(3);
    expect(est.hopFeeLamports).toBe("6000000");
    // 1000 USDC + 0.5% = 1005 USDC
    expect(est.paymentAmountRaw).toBe("1005000000");
    expect(est.paymentSolAmountLamports).not.toBeNull();
    expect(BigInt(est.paymentSolAmountLamports!)).toBeGreaterThanOrEqual(
      900_000n
    );
  });

  it("accounts for Revolver fragmented payout transactions in v2 network fees", () => {
    const base = simulateV2Estimate({
      amountDeliveredRaw: "1000000000",
      tokenMint: null,
      tokenDecimals: 9,
      tokenPriceUsd: 100,
      solPriceUsd: 100,
      hopCount: 3,
      destinationCount: 1,
      env: "mainnet",
    });
    const rev = simulateV2Estimate({
      amountDeliveredRaw: "1000000000",
      tokenMint: null,
      tokenDecimals: 9,
      tokenPriceUsd: 100,
      solPriceUsd: 100,
      hopCount: 3,
      destinationCount: 1,
      revolverFragments: 8,
      env: "mainnet",
    });
    expect(BigInt(rev.networkFeeLamports) - BigInt(base.networkFeeLamports)).toBe(
      7n * 7_000n
    );
  });
});

describe("Build & Route Challenge earnings calculator", () => {
  it("enforces $100,000 minimum qualifying volume while keeping 0.25% rev share uncapped", () => {
    const below = calculateChallengeProjection(50_000, 2_000_000);
    expect(below.qualifiesForPrize).toBe(false);
    expect(below.shortfallToQualifyUsd).toBe(50_000);
    expect(below.integratorRevenueUsd).toBe(125);
    expect(below.rankPrizesUsd.first).toBe(0);

    const qualified = calculateChallengeProjection(1_000_000, 10_000_000);
    expect(qualified.qualifiesForPrize).toBe(true);
    expect(qualified.integratorRevenueUsd).toBe(2_500);
    expect(qualified.totalFundedPoolUsd).toBe(25_000);
    expect(qualified.rankPrizesUsd.first).toBe(15_000);
    expect(qualified.rankPrizesUsd.second).toBe(6_250);
    expect(qualified.rankPrizesUsd.third).toBe(3_750);

    const capped = calculateChallengeProjection(5_000_000, 30_000_000);
    expect(capped.totalFundedPoolUsd).toBe(50_000);
  });
});
