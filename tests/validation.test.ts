import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { MULTIHOPPER_PROGRAMS } from "@/lib/multihopper/constants";
import {
  parseBatchDestinationsCsv,
  validateCustomRoute,
  validateRevolverConfig,
  validateSolanaAddress,
} from "@/lib/multihopper/validation";

describe("Solana address validation", () => {
  it("distinguishes valid on-curve wallets from off-curve PDAs and invalid strings", () => {
    const kp = Keypair.generate();
    const res = validateSolanaAddress(kp.publicKey.toBase58());
    expect(res.valid).toBe(true);
    expect(res.onCurve).toBe(true);

    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from("route"), Buffer.from([1, 2, 3])],
      new PublicKey(MULTIHOPPER_PROGRAMS.orchestrator)
    );
    const pdaRes = validateSolanaAddress(pda.toBase58());
    expect(pdaRes.valid).toBe(true);
    expect(pdaRes.onCurve).toBe(false);

    expect(validateSolanaAddress("not-a-valid-key").valid).toBe(false);
    expect(validateSolanaAddress("").valid).toBe(false);
  });
});

describe("Custom route MH_018 / MH_019 validation", () => {
  const sender = Keypair.generate().publicKey.toBase58();
  const recipient = Keypair.generate().publicKey.toBase58();
  const hop1 = Keypair.generate().publicKey.toBase58();
  const hop2 = Keypair.generate().publicKey.toBase58();
  const hop3 = Keypair.generate().publicKey.toBase58();

  it("accepts a valid mainnet custom route with bundles and explicit wallets", () => {
    const res = validateCustomRoute({
      hops: [
        { bundle: "cex", waitSeconds: 120 },
        { wallet: hop1, waitSeconds: 300 },
        { bundle: "kol", waitSeconds: 600 },
      ],
      mode: "single",
      env: "mainnet",
      sourceOwner: sender,
      recipientWallet: recipient,
    });

    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.totalWaitSeconds).toBe(1020);
    expect(res.onChainHopCount).toBe(4); // 3 hops + recipient
  });

  it("flags devnet bundle usage (MH_019)", () => {
    const res = validateCustomRoute({
      hops: [
        { bundle: "cex", waitSeconds: 120 },
        { wallet: hop1, waitSeconds: 120 },
      ],
      mode: "single",
      env: "devnet",
      sourceOwner: sender,
      recipientWallet: recipient,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("MH_019"))).toBe(true);
  });

  it("catches sender/recipient/duplicate/reserved program violations and multi-dest end-hop rules", () => {
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from("step"), Buffer.from([7])],
      new PublicKey(MULTIHOPPER_PROGRAMS.orchestrator)
    );

    const res = validateCustomRoute({
      hops: [
        { wallet: sender, waitSeconds: 10 }, // sender + wait < 20
        { wallet: MULTIHOPPER_PROGRAMS.tokenProgram, waitSeconds: 60 }, // reserved program
        { wallet: hop1, waitSeconds: 60 },
        { wallet: hop1, waitSeconds: 60 }, // duplicate
        { wallet: pda.toBase58(), waitSeconds: 60 }, // PDA as last hop of multi-dest
      ],
      mode: "multi",
      env: "devnet",
      sourceOwner: sender,
      destinationWallets: [hop2, hop3],
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("waitSeconds"))).toBe(true);
    expect(res.errors.some((e) => e.includes("sourceOwner"))).toBe(true);
    expect(res.errors.some((e) => e.includes("protocol program"))).toBe(true);
    expect(res.errors.some((e) => e.includes("duplicate"))).toBe(true);
    expect(res.errors.some((e) => e.includes("on-curve"))).toBe(true);
  });

  it("rejects contracts bundle as last hop of multi-destination route", () => {
    const res = validateCustomRoute({
      hops: [
        { bundle: "cex", waitSeconds: 60 },
        { bundle: "dex", waitSeconds: 60 },
        { bundle: "contracts", waitSeconds: 60 },
      ],
      mode: "multi",
      env: "mainnet",
      sourceOwner: sender,
      destinationWallets: [hop2],
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("contracts"))).toBe(true);
  });

  it("rejects cumulative waits exceeding 30 days", () => {
    const res = validateCustomRoute({
      hops: [
        { wallet: hop1, waitSeconds: 2_000_000 },
        { wallet: hop2, waitSeconds: 1_000_000 },
      ],
      mode: "single",
      env: "devnet",
      sourceOwner: sender,
      recipientWallet: recipient,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("30 days"))).toBe(true);
  });
});

describe("Batch CSV parser & Revolver validator", () => {
  const w1 = Keypair.generate().publicKey.toBase58();
  const w2 = Keypair.generate().publicKey.toBase58();

  it("parses CSV with header, sums exact BigInt shares, and catches duplicates", () => {
    const csv = `wallet,amount,label\n${w1},1250.5,Alice\n${w2},749.5,Bob`;
    const parsed = parseBatchDestinationsCsv(csv, 6, {
      maxDestinations: 20,
      isNativeSol: false,
    });

    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.totalRaw).toBe("2000000000");

    const dup = parseBatchDestinationsCsv(`${w1},10\n${w1},20`, 6, {
      maxDestinations: 20,
      isNativeSol: false,
    });
    expect(dup.errors.some((e) => e.includes("duplicate"))).toBe(true);
  });

  it("warns on SOL shares below rent-exempt minimum after fees (MH_017 guard)", () => {
    const parsed = parseBatchDestinationsCsv(`${w1},0.0001`, 9, {
      maxDestinations: 20,
      isNativeSol: true,
      minSolRentLamports: 890_880,
    });
    expect(parsed.errors.some((e) => e.includes("MH_017"))).toBe(true);
  });

  it("validates v2 Revolver bounds", () => {
    expect(
      validateRevolverConfig({
        fragments: 4,
        minGapSeconds: 30,
        maxGapSeconds: 120,
      })
    ).toEqual([]);
    expect(
      validateRevolverConfig({
        fragments: 1,
        minGapSeconds: 5,
        maxGapSeconds: 2,
      }).length
    ).toBe(3);
  });
});
