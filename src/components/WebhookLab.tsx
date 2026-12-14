"use client";

import React from "react";
import {
  Webhook,
  ShieldCheck,
  Send,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  RefreshCw,
} from "lucide-react";
import type {
  MultiHopperEnv,
  MultiHopperWebhookEndpoint,
  WebhookEventRecord,
} from "@/lib/multihopper/types";

interface WebhookLabProps {
  env: MultiHopperEnv;
  liveKeyConnected: boolean;
  buildApiHeaders: (includeJson?: boolean) => Record<string, string>;
}

async function hmacSha256HexBrowser(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function WebhookLab({
  env,
  liveKeyConnected,
  buildApiHeaders,
}: WebhookLabProps) {
  const [events, setEvents] = React.useState<WebhookEventRecord[]>([]);
  const [secretConfigured, setSecretConfigured] = React.useState(false);
  const [testSecret, setTestSecret] = React.useState("whsec_hopdesk_local_demo");
  const [testEventType, setTestEventType] = React.useState("solana_transfer.delivered");
  const [tamperSignature, setTamperSignature] = React.useState(false);
  const [resultBanner, setResultBanner] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [sending, setSending] = React.useState(false);

  // Live MultiHopper /api/v1/webhooks management
  const [endpoints, setEndpoints] = React.useState<MultiHopperWebhookEndpoint[]>([]);
  const [registerUrl, setRegisterUrl] = React.useState("");
  const [registerBusy, setRegisterBusy] = React.useState(false);
  const [mgmtError, setMgmtError] = React.useState<string | null>(null);
  const [newlyCreatedSecret, setNewlyCreatedSecret] = React.useState<string | null>(null);

  const loadEvents = React.useCallback(async () => {
    try {
      const res = await fetch("/api/webhooks/multihopper");
      const data = await res.json();
      if (res.ok) {
        setEvents(data.events ?? []);
        setSecretConfigured(Boolean(data.secretConfigured));
      }
    } catch {
      // ignore initial fetch errors
    }
  }, []);

  const loadRegisteredEndpoints = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/multihopper/webhooks?env=${env}`, {
        headers: buildApiHeaders(false),
      });
      const data = await res.json();
      if (res.ok) {
        setEndpoints(data.items ?? []);
        setMgmtError(null);
      }
    } catch {
      // non-fatal
    }
  }, [env, buildApiHeaders]);

  React.useEffect(() => {
    void loadEvents();
    void loadRegisteredEndpoints();
  }, [loadEvents, loadRegisteredEndpoints]);

  async function handleRegisterEndpoint() {
    if (!registerUrl.trim()) return;
    setRegisterBusy(true);
    setMgmtError(null);
    setNewlyCreatedSecret(null);
    try {
      const res = await fetch("/api/multihopper/webhooks", {
        method: "POST",
        headers: buildApiHeaders(true),
        body: JSON.stringify({
          env,
          url: registerUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMgmtError(
          `${data?.error?.code || "ERROR"}: ${data?.error?.message || "Webhook registration failed"}`
        );
        return;
      }
      if (data?.webhook?.secret) {
        setNewlyCreatedSecret(data.webhook.secret);
      }
      setRegisterUrl("");
      await loadRegisteredEndpoints();
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : "Failed to register webhook");
    } finally {
      setRegisterBusy(false);
    }
  }

  async function handleDeleteEndpoint(id: number) {
    setMgmtError(null);
    try {
      const res = await fetch(`/api/multihopper/webhooks/${id}?env=${env}`, {
        method: "DELETE",
        headers: buildApiHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) {
        setMgmtError(
          `${data?.error?.code || "ERROR"}: ${data?.error?.message || "Webhook deletion failed"}`
        );
        return;
      }
      await loadRegisteredEndpoints();
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : "Failed to delete webhook");
    }
  }

  async function fireTestWebhook() {
    setSending(true);
    setResultBanner(null);
    try {
      const payloadObj = {
        event: testEventType,
        transferId: `demo_${Date.now().toString(16)}`,
        referenceId: "hopdesk-payroll-001",
        status: testEventType.split(".")[1] || "delivered",
        amount: "2500000000",
        tokenMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        at: new Date().toISOString(),
      };
      const rawBody = JSON.stringify(payloadObj);
      const computedSig = await hmacSha256HexBrowser(rawBody, testSecret);
      const sentSig = tamperSignature
        ? `${computedSig.slice(0, 62)}00`
        : computedSig;

      const res = await fetch("/api/webhooks/multihopper", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-multihopper-signature": sentSig,
          "x-hopdesk-test-secret": testSecret,
        },
        body: rawBody,
      });
      const data = await res.json();
      if (res.ok) {
        setResultBanner({
          ok: true,
          message: `200 OK — HMAC-SHA256 verified via timingSafeEqual (${data.source}, id: ${data.id.slice(0, 8)}…)`,
        });
        await loadEvents();
      } else {
        setResultBanner({
          ok: false,
          message: `HTTP ${res.status} (${data?.error?.code}) — ${data?.error?.message}`,
        });
      }
    } catch (err) {
      setResultBanner({
        ok: false,
        message: err instanceof Error ? err.message : "Test webhook error",
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Live MultiHopper Webhook Endpoint Registry */}
      <div className="rounded-xl border border-borderSubtle bg-surface/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Webhook className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              MultiHopper Webhook Endpoints Registry ({env.toUpperCase()})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void loadRegisteredEndpoints()}
            className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-panel px-2.5 py-1 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-white"
          >
            <RefreshCw className="h-3 w-3" />
            Sync `/api/v1/webhooks`
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="url"
            value={registerUrl}
            onChange={(e) => setRegisterUrl(e.target.value)}
            placeholder="https://your-domain.vercel.app/api/webhooks/multihopper"
            className="flex-1 min-w-[260px] rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!liveKeyConnected || !registerUrl.trim() || registerBusy}
            onClick={handleRegisterEndpoint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            {registerBusy ? "Registering…" : "Register HTTPS Endpoint"}
          </button>
        </div>

        {!liveKeyConnected && (
          <p className="text-[11px] text-amber-300/90">
            Connect a live {env.toUpperCase()} API key to register or delete live MultiHopper webhook subscriptions.
          </p>
        )}

        {mgmtError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="font-mono">{mgmtError}</span>
          </div>
        )}

        {newlyCreatedSecret && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200 space-y-1">
            <div className="font-semibold">
              Webhook registered! Save this signing secret once into MULTIHOPPER_WEBHOOK_SECRET:
            </div>
            <div className="font-mono break-all text-emerald-100">
              {newlyCreatedSecret}
            </div>
          </div>
        )}

        {endpoints.length > 0 && (
          <div className="space-y-2">
            {endpoints.map((ep) => (
              <div
                key={ep.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-slate-200">
                    #{ep.id} · {ep.url}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Events: {ep.events.join(", ")}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteEndpoint(ep.id)}
                  className="text-slate-500 hover:text-rose-400 shrink-0"
                  aria-label={`Delete webhook ${ep.id}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Local HMAC Receiver & Sandbox Tester */}
      <div className="rounded-xl border border-borderSubtle bg-surface/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">
              HMAC-SHA256 Webhook Receiver (`/api/webhooks/multihopper`)
            </h3>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] border ${
              secretConfigured
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-amber-500/35 bg-amber-500/10 text-amber-300"
            }`}
          >
            {secretConfigured
              ? "SERVER SECRET ACTIVE"
              : "LOCAL VERIFICATION SANDBOX"}
          </span>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Every incoming delivery is verified against{" "}
          <code className="text-slate-300">x-multihopper-signature</code> using Node{" "}
          <code className="text-slate-300">crypto.timingSafeEqual</code> before JSON parsing.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Lifecycle Event Type
            </label>
            <select
              value={testEventType}
              onChange={(e) => setTestEventType(e.target.value)}
              className="w-full rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 font-mono text-xs text-slate-100"
            >
              <option value="solana_transfer.paid">solana_transfer.paid (v2)</option>
              <option value="solana_transfer.delivered">solana_transfer.delivered (v2)</option>
              <option value="solana_transfer.refunded">solana_transfer.refunded (v2)</option>
              <option value="transfer.hop_complete">transfer.hop_complete (v1)</option>
              <option value="transfer.completed">transfer.completed (v1)</option>
              <option value="payout.completed">payout.completed (rev-share)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Test Signing Secret
            </label>
            <input
              type="text"
              value={testSecret}
              onChange={(e) => setTestSecret(e.target.value)}
              disabled={secretConfigured}
              className="w-full rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 font-mono text-xs text-slate-100 disabled:opacity-50"
            />
          </div>
          <div className="flex flex-col justify-end gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tamperSignature}
                onChange={(e) => setTamperSignature(e.target.checked)}
                className="rounded border-borderSubtle bg-obsidian accent-rose-500"
              />
              Simulate Tampered Signature (Expect 401)
            </label>
            <button
              type="button"
              disabled={sending}
              onClick={fireTestWebhook}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? "Sending…" : "Send Signed Webhook Test"}
            </button>
          </div>
        </div>

        {resultBanner && (
          <div
            className={`flex items-center gap-2 rounded-lg border p-3 text-xs ${
              resultBanner.ok
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/35 bg-rose-500/10 text-rose-300"
            }`}
          >
            {resultBanner.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span className="font-mono">{resultBanner.message}</span>
          </div>
        )}
      </div>

      {/* Verified Delivery Log */}
      <div className="rounded-xl border border-borderSubtle bg-surface/90 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recent Verified Webhook Deliveries ({events.length})
          </h4>
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
        </div>
        {events.length === 0 ? (
          <div className="rounded-lg border border-dashed border-borderSubtle py-8 text-center text-xs text-slate-500">
            No deliveries recorded in this server session yet. Click &ldquo;Send Signed Webhook Test&rdquo; above.
          </div>
        ) : (
          <div className="space-y-2">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-lg border border-borderSubtle bg-obsidian p-3 text-xs space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-emerald-300">
                      {ev.event}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        ev.source === "server_verified"
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                          : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      }`}
                    >
                      {ev.source === "server_verified"
                        ? "SERVER VERIFIED"
                        : "LOCAL SANDBOX"}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {new Date(ev.receivedAt).toLocaleTimeString()} · HMAC Verified
                  </span>
                </div>
                <pre className="overflow-x-auto rounded bg-surface p-2 font-mono text-[11px] text-slate-300">
                  {JSON.stringify(ev.payload, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
