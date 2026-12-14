"use client";

import React from "react";
import { ShieldCheck, Sparkles, ArrowRightLeft, Coins } from "lucide-react";
import { formatRawTokenAmount, type LocalV2EstimateResult } from "@/lib/multihopper/pricing";
import type { MultiHopperEnv, V1EstimateResponse } from "@/lib/multihopper/types";

interface FeeComparisonPanelProps {
  env: MultiHopperEnv;
  engine: "v2" | "v1-easy" | "v1-custom";
  tokenSymbol: string;
  tokenDecimals: number;
  v1Estimate: V1EstimateResponse | null;
  v1Mode: "live" | "simulation";
  v1Loading: boolean;
  v2Estimate: LocalV2EstimateResult | null;
}

export function FeeComparisonPanel({
  env,
  engine,
  tokenSymbol,
  tokenDecimals,
  v1Estimate,
  v1Mode,
  v1Loading,
  v2Estimate,
}: FeeComparisonPanelProps) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* v2 One-Payment Card */}
      <div
        className={`rounded-xl border p-4 transition-colors ${
          engine === "v2"
            ? "border-cyan-500/60 bg-panel/90 shadow-[0_0_0_1px_rgba(6,182,212,0.18)]"
            : "border-borderSubtle bg-surface/75"
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            <span className="text-sm font-semibold text-slate-100">
              Solana v2 · One-Payment
            </span>
          </div>
          <span className="rounded-full bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-mono text-cyan-300 border border-cyan-500/30">
            Up to 255 dest · Revolver
          </span>
        </div>

        {v2Estimate ? (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">Net Delivered to Recipient(s)</span>
              <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                {formatRawTokenAmount(v2Estimate.amountDeliveredRaw, tokenDecimals)}{" "}
                {tokenSymbol}
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">Platform Percent Fee (0.50%)</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatRawTokenAmount(v2Estimate.platformFeeRaw, tokenDecimals)}{" "}
                {tokenSymbol}
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">
                Hop Fee ({v2Estimate.intermediateHops} intermediate ·{" "}
                {Math.round(v2Estimate.rampFactor * 100)}% ramp)
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatRawTokenAmount(v2Estimate.hopFeeLamports, 9, 6)} SOL
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">Network Execution Fees</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatRawTokenAmount(v2Estimate.networkFeeLamports, 9, 6)} SOL
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="flex items-center gap-1.5 text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                TRM Screening ({v2Estimate.screeningScreens} screen
                {v2Estimate.screeningScreens === 1 ? "" : "s"} · $0.04/ea)
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatRawTokenAmount(v2Estimate.screeningFeeLamports, 9, 6)} SOL
              </span>
            </div>
            <div className="flex items-center justify-between pt-1.5">
              <span className="font-semibold text-slate-200">Total User Sends</span>
              <div className="text-right font-mono tabular-nums">
                <div className="font-bold text-white">
                  {formatRawTokenAmount(v2Estimate.paymentAmountRaw, tokenDecimals)}{" "}
                  {tokenSymbol}
                </div>
                {v2Estimate.paymentSolAmountLamports && (
                  <div className="text-[11px] text-cyan-300">
                    + {formatRawTokenAmount(v2Estimate.paymentSolAmountLamports, 9, 6)}{" "}
                    SOL (fees)
                  </div>
                )}
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between rounded-lg bg-emerald-500/10 px-3 py-2 border border-emerald-500/25">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
                <Coins className="h-3.5 w-3.5" />
                Your Atomic Integrator Revenue (0.25%)
              </span>
              <span className="font-mono text-xs font-bold text-emerald-300 tabular-nums">
                +{formatRawTokenAmount(v2Estimate.integratorShareRaw, tokenDecimals)}{" "}
                {tokenSymbol}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 pt-1">
              MultiHopper fronts account rent deposits; users send 1 plain transfer from any wallet or exchange.
            </p>
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-slate-500">
            Enter a valid amount to compute v2 fees.
          </div>
        )}
      </div>

      {/* v1 Programmable Route Card */}
      <div
        className={`rounded-xl border p-4 transition-colors ${
          engine !== "v2"
            ? "border-emerald-500/60 bg-panel/90 shadow-[0_0_0_1px_rgba(16,185,129,0.18)]"
            : "border-borderSubtle bg-surface/75"
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-emerald-400" />
            <span className="text-sm font-semibold text-slate-100">
              Solana v1 · Programmable Route
            </span>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-mono border ${
              v1Mode === "live"
                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                : "bg-amber-500/10 text-amber-300 border-amber-500/30"
            }`}
          >
            {v1Loading
              ? "Quoting…"
              : v1Mode === "live"
                ? `LIVE ${env.toUpperCase()} QUOTE`
                : "MATH SIMULATION"}
          </span>
        </div>

        {v1Estimate ? (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">Net Delivered (hopAmountRaw)</span>
              <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                {formatRawTokenAmount(v1Estimate.hopAmountRaw, tokenDecimals)}{" "}
                {tokenSymbol}
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">
                Fee Tier &amp; Percent ({(v1Estimate.percentFeeBps / 100).toFixed(2)}%)
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {v1Estimate.tier} ·{" "}
                {formatRawTokenAmount(v1Estimate.percentFeeRaw, tokenDecimals)}{" "}
                {tokenSymbol}
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">Per-Hop Protocol Flat Charge</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatRawTokenAmount(v1Estimate.totalFlatFeeLamports, 9, 6)} SOL
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">
                TRM Screening ({env === "mainnet" ? "0.002 SOL/wallet" : "Devnet"})
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatRawTokenAmount(
                  v1Estimate.sol.breakdown.screeningFeeLamports,
                  9,
                  6
                )}{" "}
                SOL
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-borderSubtle/70">
              <span className="text-slate-400">
                Up-Front SOL Required (incl. refundable rent)
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatRawTokenAmount(
                  v1Estimate.sol.requiredSolUpFrontLamports,
                  9,
                  5
                )}{" "}
                SOL
              </span>
            </div>
            <div className="flex items-center justify-between pt-1.5">
              <span className="text-slate-400">Refundable Account Rent</span>
              <span className="font-mono text-emerald-400 tabular-nums">
                ~{formatRawTokenAmount(v1Estimate.sol.refundableLamports, 9, 5)} SOL
                returned
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between rounded-lg bg-emerald-500/10 px-3 py-2 border border-emerald-500/25">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
                <Coins className="h-3.5 w-3.5" />
                Your Atomic Integrator Revenue (0.25%)
              </span>
              <span className="font-mono text-xs font-bold text-emerald-300 tabular-nums">
                +
                {formatRawTokenAmount(
                  v1Estimate.integratorPercentShare,
                  tokenDecimals
                )}{" "}
                {tokenSymbol}
              </span>
            </div>
            {v1Estimate.cappedAtTierBoundary && (
              <div className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300 border border-amber-500/30">
                Tier-boundary cap active (`cappedAtTierBoundary: true`): wallet spends slightly less than gross amount.
              </div>
            )}
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-slate-500">
            Enter a valid amount to compute v1 quote.
          </div>
        )}
      </div>
    </div>
  );
}
