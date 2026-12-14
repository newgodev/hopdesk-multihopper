import crypto from "crypto";
import type { WebhookEventRecord } from "./types";

const MAX_STORED_EVENTS = 50;
const recentWebhookEvents: WebhookEventRecord[] = [];

export const SUPPORTED_WEBHOOK_EVENTS = [
  "transfer.quote_created",
  "transfer.deposit_confirmed",
  "transfer.processing",
  "transfer.phase_changed",
  "transfer.hop_complete",
  "transfer.completed",
  "transfer.failed",
  "transfer.expired",
  "transfer.refunded",
  "transfer.recoverable",
  "transfer.rescued",
  "transfer.rent_reclaimed",
  "solana_transfer.paid",
  "solana_transfer.delivered",
  "solana_transfer.refunded",
  "solana_transfer.payment_window_closed",
  "payout.completed",
] as const;

export function signWebhookPayload(rawBody: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");
}

/**
 * Verifies MultiHopper's `x-multihopper-signature` HMAC-SHA256 hex digest using constant-time comparison.
 */
export function verifyMultiHopperSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string | null | undefined
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }
  const normalizedSig = signatureHeader.trim().replace(/^sha256=/i, "");
  if (!/^[a-fA-F0-9]{64}$/.test(normalizedSig)) {
    return false;
  }

  const expectedHex = signWebhookPayload(rawBody, secret);
  const sigBuf = Buffer.from(normalizedSig.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "utf8");

  if (sigBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export function recordWebhookEvent(record: WebhookEventRecord): void {
  recentWebhookEvents.unshift(record);
  if (recentWebhookEvents.length > MAX_STORED_EVENTS) {
    recentWebhookEvents.length = MAX_STORED_EVENTS;
  }
}

export function getRecentWebhookEvents(): WebhookEventRecord[] {
  return [...recentWebhookEvents];
}

export function clearRecentWebhookEvents(): void {
  recentWebhookEvents.length = 0;
}
