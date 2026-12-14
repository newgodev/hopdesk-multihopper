"use client";

import React from "react";
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
  AlertTriangle,
} from "lucide-react";
import { formatRawTokenAmount } from "@/lib/multihopper/pricing";
import { getSolscanTxUrl } from "@/lib/solana/rpc";
import type { V1StageProgressEvent } from "@/lib/solana/transactions";
import type {
  MultiHopperEnv,
  V1Transfer,
  V2Transfer,
} from "@/lib/multihopper/types";

interface TransferExecutionModalProps {
  open: boolean;
  onClose: () => void;
  env: MultiHopperEnv;
  tokenSymbol: string;
  tokenDecimals: number;
  activeV2Transfer: V2Transfer | null;
  activeV1Transfer: V1Transfer | null;
  v1Stages: V1StageProgressEvent[];
  walletConnected: boolean;
  onPayV2WithWallet: () => Promise<void>;
  onResumeV1Prepare: () => Promise<void>;
  onRefreshStatus: () => Promise<void>;
  executing: boolean;
  lastTxSignature: string | null;
  executionError: string | null;
}

export function TransferExecutionModal({
  open,
  onClose,
  env,
  tokenSymbol,
  tokenDecimals,
  activeV2Transfer,
  activeV1Transfer,
  v1Stages,
  walletConnected,
  onPayV2WithWallet,
  onResumeV1Prepare,
  onRefreshStatus,
  executing,
  lastTxSignature,
  executionError,
}: TransferExecutionModalProps) {
  const [copiedField, setCopiedField] = React.useState<string | null>(null);

  if (!open || (!activeV2Transfer && !activeV1Transfer)) return null;

  function copyText(label: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 1600);
  }

  function exportAuditReceipt() {
    const receipt = {
      schema: "hopdesk.compliance_receipt.v1",
      generatedAt: new Date().toISOString(),
      environment: env,
      complianceGate:
        env === "mainnet"
          ? "TRM Labs on-chain smart-contract screening enforced"
          : "Devnet test environment",
      engine: activeV2Transfer ? "solana-v2-one-payment" : "solana-v1-programmable",
      paymentTxSignature: lastTxSignature,
      transfer: activeV2Transfer ?? activeV1Transfer,
    };
    const blob = new Blob([JSON.stringify(receipt, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const idStr = activeV2Transfer
      ? activeV2Transfer.transferId.slice(0, 12)
      : String(activeV1Transfer?.id ?? "transfer");
    a.href = url;
    a.download = `hopdesk-receipt-${env}-${idStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-borderSubtle bg-surface shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-borderSubtle bg-panel px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                {activeV2Transfer
                  ? "Solana v2 One-Payment Execution"
                  : `Solana v1 Programmable Route #${activeV1Transfer?.id}`}
              </h3>
              <p className="text-[11px] font-mono text-slate-400">
                Cluster: {env.toUpperCase()} · Non-Custodial Vault Settlement
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefreshStatus}
              className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-surface px-2.5 py-1 text-xs text-slate-300 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Poll Chain
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-slate-400 hover:bg-surface hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="max-h-[75vh] overflow-y-auto p-5 space-y-4">
          {executionError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Execution Attention Required</div>
                <div className="mt-0.5 font-mono text-[11px]">{executionError}</div>
              </div>
            </div>
          )}

          {/* v2 One-Payment View */}
          {activeV2Transfer && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-borderSubtle bg-obsidian p-3.5">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Transfer ID
                  </div>
                  <div className="font-mono text-xs text-slate-200">
                    {activeV2Transfer.transferId}
                  </div>
                </div>
                <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-3 py-1 font-mono text-xs font-semibold uppercase text-cyan-300">
                  {activeV2Transfer.status}
                </span>
              </div>

              {activeV2Transfer.payment &&
                activeV2Transfer.status === "awaiting_payment" && (
                  <div className="rounded-xl border border-cyan-500/35 bg-panel/80 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-cyan-300">
                        One-Payment Funding Instructions
                      </span>
                      <span className="flex items-center gap-1 font-mono text-[11px] text-amber-300">
                        <Clock className="h-3.5 w-3.5" />
                        Pay by {new Date(activeV2Transfer.payment.payBy).toLocaleTimeString()}
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-obsidian p-2.5 border border-borderSubtle">
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase text-slate-500">
                            Program Intake Address (SOL / Fees)
                          </div>
                          <div className="truncate font-mono text-slate-200">
                            {activeV2Transfer.payment.address}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            copyText("addr", activeV2Transfer.payment!.address)
                          }
                          className="inline-flex items-center gap-1 rounded border border-borderSubtle px-2 py-1 text-[11px] text-slate-300 hover:text-white"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedField === "addr" ? "Copied" : "Copy"}
                        </button>
                      </div>

                      {activeV2Transfer.payment.tokenAccount && (
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-obsidian p-2.5 border border-borderSubtle">
                          <div className="min-w-0">
                            <div className="text-[10px] uppercase text-slate-500">
                              Pre-Created Token Account (Send {tokenSymbol} Here)
                            </div>
                            <div className="truncate font-mono text-slate-200">
                              {activeV2Transfer.payment.tokenAccount}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                "ta",
                                activeV2Transfer.payment!.tokenAccount!
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-borderSubtle px-2 py-1 text-[11px] text-slate-300 hover:text-white"
                          >
                            <Copy className="h-3 w-3" />
                            {copiedField === "ta" ? "Copied" : "Copy"}
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg bg-obsidian p-2.5 border border-borderSubtle">
                          <div className="text-[10px] uppercase text-slate-500">
                            Exact Principal + 0.5% Fee
                          </div>
                          <div className="font-mono text-sm font-bold text-white tabular-nums">
                            {formatRawTokenAmount(
                              activeV2Transfer.payment.amount,
                              tokenDecimals
                            )}{" "}
                            {tokenSymbol}
                          </div>
                        </div>
                        {activeV2Transfer.payment.solAmount && (
                          <div className="rounded-lg bg-obsidian p-2.5 border border-borderSubtle">
                            <div className="text-[10px] uppercase text-slate-500">
                              SOL Hop + TRM Screening Fees
                            </div>
                            <div className="font-mono text-sm font-bold text-cyan-300 tabular-nums">
                              {formatRawTokenAmount(
                                activeV2Transfer.payment.solAmount,
                                9,
                                6
                              )}{" "}
                              SOL
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!walletConnected || executing}
                      onClick={onPayV2WithWallet}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                    >
                      {executing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Wallet className="h-4 w-4" />
                      )}
                      {walletConnected
                        ? executing
                          ? "Awaiting Wallet Signature & On-Chain Confirmation..."
                          : "Sign & Pay Atomically with Connected Solana Wallet"
                        : "Connect a Solana Wallet Above (or send manually from any exchange)"}
                    </button>
                  </div>
                )}

              {activeV2Transfer.progress && (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-borderSubtle bg-obsidian p-3">
                    <div className="text-slate-400">Hops Executed</div>
                    <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                      {activeV2Transfer.progress.hops.done} /{" "}
                      {activeV2Transfer.progress.hops.total}
                    </div>
                  </div>
                  <div className="rounded-lg border border-borderSubtle bg-obsidian p-3">
                    <div className="text-slate-400">Payouts Settled</div>
                    <div className="mt-1 font-mono text-lg font-bold text-violet-300">
                      {activeV2Transfer.progress.payouts.paid} /{" "}
                      {activeV2Transfer.progress.payouts.total}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* v1 Multi-stage Execution View */}
          {activeV1Transfer && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-borderSubtle bg-obsidian p-3.5">
                <div>
                  <div className="text-[11px] text-slate-500">
                    Support Ref: {activeV1Transfer.supportBundleId || `#${activeV1Transfer.id}`}
                  </div>
                  <div className="font-mono text-xs text-slate-200">
                    Phase: {activeV1Transfer.phase ?? "quoted"} · Hops:{" "}
                    {activeV1Transfer.progress?.hopsCompleted ?? 0}/
                    {activeV1Transfer.progress?.hopsTotal ?? activeV1Transfer.hops ?? 3}
                  </div>
                </div>
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-mono text-xs font-semibold uppercase text-emerald-300">
                  {activeV1Transfer.status}
                </span>
              </div>

              <div className="space-y-2">
                {v1Stages.map((s, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {s.status === "done" ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : s.status === "running" ? (
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-400 shrink-0" />
                      ) : s.status === "error" ? (
                        <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                      ) : (
                        <Clock className="h-4 w-4 text-slate-500 shrink-0" />
                      )}
                      <span className="truncate text-slate-200">{s.detail}</span>
                    </div>
                    {s.signature && (
                      <a
                        href={getSolscanTxUrl(s.signature, env)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-400 hover:underline shrink-0"
                      >
                        {s.signature.slice(0, 8)}…
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>

              {(activeV1Transfer.status === "quote" ||
                activeV1Transfer.status === "awaiting_signature") && (
                <button
                  type="button"
                  disabled={!walletConnected || executing}
                  onClick={onResumeV1Prepare}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  {executing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wallet className="h-4 w-4" />
                  )}
                  Prepare, Sign &amp; Broadcast Ordered Bundle (Resumable)
                </button>
              )}
            </div>
          )}

          {lastTxSignature && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs">
              <span className="text-emerald-300 font-medium">
                Latest Confirmed Solana Transaction
              </span>
              <a
                href={getSolscanTxUrl(lastTxSignature, env)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-emerald-200 hover:underline"
              >
                {lastTxSignature.slice(0, 12)}…{lastTxSignature.slice(-8)}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-borderSubtle bg-panel px-5 py-3">
          <span className="text-[11px] text-slate-400">
            TRM screening &amp; vault settlement enforced on-chain by MultiHopper smart contracts.
          </span>
          <button
            type="button"
            onClick={exportAuditReceipt}
            className="inline-flex items-center gap-1.5 rounded-md border border-borderSubtle bg-surface px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Export Compliance Receipt (JSON)
          </button>
        </div>
      </div>
    </div>
  );
}
