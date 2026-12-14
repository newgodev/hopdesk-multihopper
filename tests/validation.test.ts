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

  it("rejects off-curve PDA or sender-equal recipientWallet in single-recipient custom routes", () => {
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), Buffer.from([9])],
      new PublicKey(MULTIHOPPER_PROGRAMS.orchestrator)
    );
    const pdaRecipientRes = validateCustomRoute({
      hops: [
        { wallet: hop1, waitSeconds: 60 },
        { wallet: hop2, waitSeconds: 60 },
      ],
      mode: "single",
      env: "devnet",
      sourceOwner: sender,
      recipientWallet: pda.toBase58(),
    });
    expect(pdaRecipientRes.valid).toBe(false);
    expect(pdaRecipientRes.errors.some((e) => e.includes("recipientWallet"))).toBe(true);

    const selfRecipientRes = validateCustomRoute({
      hops: [
        { wallet: hop1, waitSeconds: 60 },
        { wallet: hop2, waitSeconds: 60 },
      ],
      mode: "single",
      env: "devnet",
      sourceOwner: sender,
      recipientWallet: sender,
    });
    expect(selfRecipientRes.valid).toBe(false);
    expect(selfRecipientRes.errors.some((e) => e.includes("identical to sourceOwner"))).toBe(true);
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

  it("rejects SOL shares below rent-exempt minimum without leaking invalid rows into totals and differentiates v1 vs v2 fee semantics", () => {
    const tooSmallV1 = parseBatchDestinationsCsv(`${w1},0.0001`, 9, {
      maxDestinations: 20,
      isNativeSol: true,
      minSolRentLamports: 890_880,
      feeMode: "v1",
    });
    expect(tooSmallV1.errors.some((e) => e.includes("MH_017"))).toBe(true);
    expect(tooSmallV1.rows).toHaveLength(0);
    expect(tooSmallV1.totalRaw).toBe("0");

    // 0.000891 SOL = 891,000 lamports: valid in v2 (fees paid on top), rejected in v1 (0.5% reduces below 890,880)
    const boundaryV2 = parseBatchDestinationsCsv(`${w1},0.000891`, 9, {
      maxDestinations: 255,
      isNativeSol: true,
      minSolRentLamports: 890_880,
      feeMode: "v2",
    });
    expect(boundaryV2.errors).toEqual([]);
    expect(boundaryV2.rows).toHaveLength(1);

    const boundaryV1 = parseBatchDestinationsCsv(`${w1},0.000891`, 9, {
      maxDestinations: 20,
      isNativeSol: true,
      minSolRentLamports: 890_880,
      feeMode: "v1",
    });
    expect(boundaryV1.errors.some((e) => e.includes("MH_017"))).toBe(true);
    expect(boundaryV1.rows).toHaveLength(0);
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
