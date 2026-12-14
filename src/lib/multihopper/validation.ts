import { PublicKey } from "@solana/web3.js";
import {
  HOP_BUNDLES,
  MULTIHOPPER_PROGRAMS,
  PROTOCOL_LIMITS,
} from "./constants";
import { parseTokenAmountToRaw } from "./pricing";
import type {
  CustomHopSpec,
  HopBundleId,
  MultiHopperEnv,
  V2RevolverConfig,
} from "./types";

const RESERVED_PROTOCOL_ADDRESSES = new Set<string>(
  Object.values(MULTIHOPPER_PROGRAMS)
);

const VALID_BUNDLES = new Set<HopBundleId>(HOP_BUNDLES.map((b) => b.id));

export interface AddressValidationResult {
  valid: boolean;
  onCurve: boolean;
  error?: string;
}

export function validateSolanaAddress(address: string): AddressValidationResult {
  const trimmed = address.trim();
  if (!trimmed) {
    return { valid: false, onCurve: false, error: "Address is required" };
  }
  try {
    const pk = new PublicKey(trimmed);
    // Ensure canonical base58 roundtrip matches input
    if (pk.toBase58() !== trimmed) {
      return {
        valid: false,
        onCurve: false,
        error: "Address is not canonical Base58",
      };
    }
    const onCurve = PublicKey.isOnCurve(pk.toBytes());
    return { valid: true, onCurve };
  } catch {
    return {
      valid: false,
      onCurve: false,
      error: "Invalid Solana Base58 public key",
    };
  }
}

export interface CustomRouteValidationInput {
  hops: CustomHopSpec[];
  mode: "single" | "multi";
  env: MultiHopperEnv;
  sourceOwner?: string;
  recipientWallet?: string;
  destinationWallets?: string[];
}

export interface CustomRouteValidationResult {
  valid: boolean;
  errors: string[];
  totalWaitSeconds: number;
  onChainHopCount: number;
}

/**
 * Client-side preflight mirroring MultiHopper MH_018 / MH_019 rules before hitting /estimate or /transfers.
 */
export function validateCustomRoute(
  input: CustomRouteValidationInput
): CustomRouteValidationResult {
  const errors: string[] = [];
  const { hops, mode, env } = input;

  const minHops =
    mode === "single"
      ? PROTOCOL_LIMITS.v1MinCustomHopsSingle
      : PROTOCOL_LIMITS.v1MinCustomHopsMulti;
  const maxHops =
    mode === "single"
      ? PROTOCOL_LIMITS.v1MaxCustomHopsSingle
      : PROTOCOL_LIMITS.v1MaxCustomHopsMulti;

  if (hops.length < minHops || hops.length > maxHops) {
    errors.push(
      `Custom route requires ${minHops}–${maxHops} hops for ${
        mode === "single" ? "single recipient" : "multi-destination"
      } (got ${hops.length}).`
    );
  }

  const seenWallets = new Set<string>();
  const destSet = new Set(
    (input.destinationWallets ?? []).map((w) => w.trim()).filter(Boolean)
  );
  let totalWaitSeconds = 0;

  hops.forEach((hop, idx) => {
    const label = `route.hops[${idx}]`;

    if (
      !Number.isInteger(hop.waitSeconds) ||
      hop.waitSeconds < PROTOCOL_LIMITS.minWaitSeconds ||
      hop.waitSeconds > PROTOCOL_LIMITS.maxArrivalSeconds
    ) {
      errors.push(
        `${label}: waitSeconds must be an integer between ${PROTOCOL_LIMITS.minWaitSeconds} and ${PROTOCOL_LIMITS.maxArrivalSeconds}.`
      );
    } else {
      totalWaitSeconds += hop.waitSeconds;
    }

    if ("bundle" in hop) {
      if (!VALID_BUNDLES.has(hop.bundle)) {
        errors.push(`${label}: unknown bundle "${hop.bundle}".`);
      }
      if (env === "devnet") {
        errors.push(
          `${label}: bundle hops are unavailable on devnet (MH_019); use explicit wallet addresses on devnet.`
        );
      }
      if (
        mode === "multi" &&
        idx === hops.length - 1 &&
        hop.bundle === "contracts"
      ) {
        errors.push(
          `${label}: "contracts" bundle cannot be the last hop of a multi-destination route.`
        );
      }
    } else {
      const addr = hop.wallet.trim();
      const check = validateSolanaAddress(addr);
      if (!check.valid) {
        errors.push(`${label}: ${check.error}`);
        return;
      }
      if (RESERVED_PROTOCOL_ADDRESSES.has(addr)) {
        errors.push(`${label}: protocol program address cannot be a hop.`);
      }
      if (input.sourceOwner && addr === input.sourceOwner.trim()) {
        errors.push(`${label}: sender (sourceOwner) cannot also be a hop.`);
      }
      if (input.recipientWallet && addr === input.recipientWallet.trim()) {
        errors.push(
          `${label}: recipientWallet cannot be a hop (the route already ends on it).`
        );
      }
      if (destSet.has(addr)) {
        errors.push(`${label}: destination wallet cannot also be a hop.`);
      }
      if (seenWallets.has(addr)) {
        errors.push(`${label}: duplicate hop wallet "${addr.slice(0, 8)}...".`);
      }
      seenWallets.add(addr);

      if (mode === "multi" && idx === hops.length - 1 && !check.onCurve) {
        errors.push(
          `${label}: last hop of a multi-destination route must be a regular on-curve wallet (not a PDA/program).`
        );
      }
    }
  });

  if (mode === "single" && input.recipientWallet?.trim()) {
    const recipientAddr = input.recipientWallet.trim();
    const recCheck = validateSolanaAddress(recipientAddr);
    if (!recCheck.valid) {
      errors.push(`recipientWallet: ${recCheck.error}`);
    } else {
      if (!recCheck.onCurve) {
        errors.push(
          "recipientWallet: must be a regular on-curve wallet (not a PDA/program), because the route ends on it."
        );
      }
      if (RESERVED_PROTOCOL_ADDRESSES.has(recipientAddr)) {
        errors.push("recipientWallet: protocol program address cannot be the recipient.");
      }
      if (input.sourceOwner && recipientAddr === input.sourceOwner.trim()) {
        errors.push("recipientWallet: cannot be identical to sourceOwner.");
      }
    }
  }

  if (totalWaitSeconds > PROTOCOL_LIMITS.maxArrivalSeconds) {
    errors.push(
      `Total route wait time (${totalWaitSeconds}s) exceeds maximum 30 days (${PROTOCOL_LIMITS.maxArrivalSeconds}s).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    totalWaitSeconds,
    onChainHopCount: mode === "single" ? hops.length + 1 : hops.length,
  };
}

export interface ParsedBatchRow {
  address: string;
  amountTokens: string;
  amountRaw: string;
  label?: string;
}

export interface ParsedBatchResult {
  rows: ParsedBatchRow[];
  totalRaw: string;
  errors: string[];
}

/**
 * Parses CSV/TSV/newline batch payout rows:
 *   wallet,amount[,label]
 * Performs Base58 validation, duplicate detection, exact BigInt conversion, and SOL rent-exempt threshold checks.
 */
export function parseBatchDestinationsCsv(
  rawText: string,
  decimals: number,
  options: {
    maxDestinations: number;
    isNativeSol: boolean;
    minSolRentLamports?: number;
    feeMode?: "v1" | "v2";
  }
): ParsedBatchResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  const rows: ParsedBatchRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  let total = 0n;

  lines.forEach((line, index) => {
    // Allow optional CSV header line
    if (
      index === 0 &&
      /^(address|wallet|recipient)/i.test(line)
    ) {
      return;
    }

    const parts = line.split(/[,\t;]+/).map((p) => p.trim());
    if (parts.length < 2) {
      errors.push(`Line ${index + 1}: expected "wallet,amount" format.`);
      return;
    }

    const [address = "", amountStr = "", label] = parts;
    const addrCheck = validateSolanaAddress(address);
    if (!addrCheck.valid) {
      errors.push(`Line ${index + 1}: invalid Solana wallet "${address}".`);
      return;
    }

    if (seen.has(address)) {
      errors.push(`Line ${index + 1}: duplicate recipient wallet "${address.slice(0, 8)}...".`);
      return;
    }
    seen.add(address);

    let amountRaw: bigint;
    try {
      amountRaw = parseTokenAmountToRaw(amountStr, decimals);
    } catch (err) {
      errors.push(
        `Line ${index + 1}: ${err instanceof Error ? err.message : "invalid amount"}`
      );
      return;
    }

    if (amountRaw <= 0n) {
      errors.push(`Line ${index + 1}: amount must be greater than 0.`);
      return;
    }

    if (options.isNativeSol) {
      const minRent = BigInt(
        options.minSolRentLamports ?? PROTOCOL_LIMITS.solRentExemptFallbackLamports
      );
      // In v2, destination amounts are net delivered (fees are added on top by payer).
      // In v1, fees come out of amountRaw, so estimate post-0.5% net payout to guard against MH_017.
      const effectiveReceived =
        options.feeMode === "v2" ? amountRaw : (amountRaw * 9950n) / 10000n;
      if (effectiveReceived < minRent) {
        errors.push(
          `Line ${index + 1}: SOL share (${amountStr} SOL) is below the ${minRent.toString()}-lamport rent-exempt minimum${
            options.feeMode === "v2" ? "" : " after fees (risk of MH_017)"
          }.`
        );
        return;
      }
    }

    total += amountRaw;
    rows.push({
      address,
      amountTokens: amountStr,
      amountRaw: amountRaw.toString(),
      label: label || undefined,
    });
  });

  if (rows.length > options.maxDestinations) {
    errors.push(
      `Destination count (${rows.length}) exceeds limit (${options.maxDestinations}).`
    );
  }

  return {
    rows,
    totalRaw: total.toString(),
    errors,
  };
}

export function validateRevolverConfig(
  revolver: V2RevolverConfig | undefined
): string[] {
  if (!revolver) return [];
  const errors: string[] = [];
  if (
    !Number.isInteger(revolver.fragments) ||
    revolver.fragments < PROTOCOL_LIMITS.v2RevolverMinFragments ||
    revolver.fragments > PROTOCOL_LIMITS.v2RevolverMaxFragments
  ) {
    errors.push(
      `Revolver fragments must be an integer between ${PROTOCOL_LIMITS.v2RevolverMinFragments} and ${PROTOCOL_LIMITS.v2RevolverMaxFragments}.`
    );
  }
  if (!Number.isInteger(revolver.minGapSeconds) || revolver.minGapSeconds < 10) {
    errors.push("Revolver minGapSeconds must be an integer >= 10 seconds.");
  }
  if (
    !Number.isInteger(revolver.maxGapSeconds) ||
    revolver.maxGapSeconds < revolver.minGapSeconds
  ) {
    errors.push("Revolver maxGapSeconds must be >= minGapSeconds.");
  }
  return errors;
}

export function generateExternalId(prefix = "hopdesk"): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`;
}
