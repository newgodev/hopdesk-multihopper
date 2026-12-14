import { describe, expect, it } from "vitest";
import {
  clearRecentWebhookEvents,
  getRecentWebhookEvents,
  recordWebhookEvent,
  signWebhookPayload,
  verifyMultiHopperSignature,
} from "@/lib/multihopper/webhook";

describe("MultiHopper HMAC-SHA256 webhook verification", () => {
  const secret = "whsec_test_1234567890abcdef";
  const body = JSON.stringify({
    event: "solana_transfer.delivered",
    transferId: "3f9c00001",
    amount: "200000000",
  });

  it("verifies valid lowercase, uppercase, and sha256=-prefixed signatures", () => {
    const sig = signWebhookPayload(body, secret);
    expect(verifyMultiHopperSignature(body, sig, secret)).toBe(true);
    expect(verifyMultiHopperSignature(body, sig.toUpperCase(), secret)).toBe(true);
    expect(verifyMultiHopperSignature(body, `sha256=${sig}`, secret)).toBe(true);
  });

  it("rejects tampered payloads, altered digests, malformed hex, or missing secrets", () => {
    const sig = signWebhookPayload(body, secret);
    const tamperedBody = body.replace("200000000", "200000001");
    expect(verifyMultiHopperSignature(tamperedBody, sig, secret)).toBe(false);

    const flippedSig =
      (sig[0] === "a" ? "b" : "a") + sig.slice(1);
    expect(verifyMultiHopperSignature(body, flippedSig, secret)).toBe(false);
    expect(verifyMultiHopperSignature(body, "short", secret)).toBe(false);
    expect(verifyMultiHopperSignature(body, "z".repeat(64), secret)).toBe(false);
    expect(verifyMultiHopperSignature(body, sig, "")).toBe(false);
    expect(verifyMultiHopperSignature(body, null, secret)).toBe(false);
  });

  it("maintains bounded recent event buffer", () => {
    clearRecentWebhookEvents();
    recordWebhookEvent({
      id: "ev-1",
      receivedAt: new Date().toISOString(),
      event: "transfer.completed",
      signatureValid: true,
      source: "server_verified",
      payload: { id: 42 },
    });
    expect(getRecentWebhookEvents()).toHaveLength(1);
    clearRecentWebhookEvents();
    expect(getRecentWebhookEvents()).toHaveLength(0);
  });
});
