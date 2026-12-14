"use client";

import React from "react";
import {
  TrendingUp,
  ShieldAlert,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  Award,
  Coins,
} from "lucide-react";
import {
  calculateChallengeProjection,
  formatRawTokenAmount,
} from "@/lib/multihopper/pricing";
import { getSolscanAccountUrl, type RewardsWalletPreflight } from "@/lib/solana/rpc";
import type { MultiHopperEnv, V1UsageResponse } from "@/lib/multihopper/types";

interface RevenueDashboardProps {
  env: MultiHopperEnv;
  usage: V1UsageResponse | null;
  usageMode: "live" | "simulation";
  rewardsWallet: string;
  onRewardsWalletChange: (addr: string) => void;
  onRefreshUsage: () => Promise<void>;
}

export function RevenueDashboard({
  env,
  usage,
  usageMode,
  rewardsWallet,
  onRewardsWalletChange,
  onRefreshUsage,
}: RevenueDashboardProps) {
  const [yourVolumeUsd, setYourVolumeUsd] = React.useState(250_000);
  const [combinedVolumeUsd, setCombinedVolumeUsd] = React.useState(4_000_000);
  const [preflight, setPreflight] = React.useState<RewardsWalletPreflight | null>(null);
  const [checkingWallet, setCheckingWallet] = React.useState(false);
  const [walletCheckError, setWalletCheckError] = React.useState<string | null>(null);

  const projection = React.useMemo(
    () => calculateChallengeProjection(yourVolumeUsd, combinedVolumeUsd),
    [yourVolumeUsd, combinedVolumeUsd]
  );

  const runWalletCheck = React.useCallback(async () => {
    if (!rewardsWallet.trim()) return;
    setCheckingWallet(true);
    setWalletCheckError(null);
    try {
      const res = await fetch(
        `/api/solana/wallet-check?address=${encodeURIComponent(
          rewardsWallet.trim()
        )}&env=${env}`
      );
      const data = await res.json();
      if (!res.ok) {
        setWalletCheckError(data?.error?.message || "Wallet RPC check failed");
        setPreflight(null);
      } else {
        setPreflight(data.preflight);
      }
    } catch (err) {
      setWalletCheckError(
        err instanceof Error ? err.message : "Failed to contact Solana RPC"
      );
    } finally {
      setCheckingWallet(false);
    }
  }, [rewardsWallet, env]);

  React.useEffect(() => {
    void runWalletCheck();
  }, [runWalletCheck]);

  return (
    <div className="space-y-5">
      {/* Top KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-borderSubtle bg-surface/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Integration Transfers</span>
            <span className="font-mono text-[10px] uppercase text-cyan-300">
              {usageMode}
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {usage?.totalTransfers ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {usage?.completedTransfers ?? 0} completed · {usage?.failedTransfers ?? 0} failed
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface/90 p-4">
          <div className="text-xs text-slate-400">SOL Fee Share Earned (0.25%)</div>
          <div className="mt-2 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
            {formatRawTokenAmount(usage?.totalFlatFeeEarned ?? 0, 9, 5)} SOL
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Paid atomically on-chain per route
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface/90 p-4">
          <div className="text-xs text-slate-400">SPL Token Fee Payouts</div>
          <div className="mt-2 font-mono text-2xl font-bold text-cyan-300 tabular-nums">
            {usage?.tokenFeesEarned.length ?? 0} Mints
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {usage?.totalPayouts ?? 0} on-chain fee events credited
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Usage Telemetry</span>
            <button
              type="button"
              onClick={onRefreshUsage}
              className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
            >
              <RefreshCw className="h-3 w-3" />
              Sync
            </button>
          </div>
          <div className="mt-2 font-mono text-sm font-semibold text-slate-200">
            GET /api/v1/usage
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Mode: {usage?.isTestMode ? "Test Accounting" : "Live Mainnet"}
          </div>
        </div>
      </div>

      {/* Rewards Wallet Rent-Exempt Pre-Flight Checker (Prevents MH_091) */}
      <div className="rounded-xl border border-borderSubtle bg-surface/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-white">
              Integrator Rewards Wallet On-Chain Pre-Flight (MH_091 Guard)
            </h3>
          </div>
          <button
            type="button"
            onClick={runWalletCheck}
            disabled={checkingWallet}
            className="inline-flex items-center gap-1.5 rounded-md border border-borderSubtle bg-panel px-3 py-1 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-white"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${checkingWallet ? "animate-spin" : ""}`}
            />
            Verify on Solana {env.toUpperCase()} RPC
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={rewardsWallet}
            onChange={(e) => onRewardsWalletChange(e.target.value)}
            placeholder="Registered Solana rewards wallet address"
            className="flex-1 min-w-[280px] rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
          <a
            href={getSolscanAccountUrl(rewardsWallet, env)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-xs text-cyan-300 hover:text-white"
          >
            Solscan
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {walletCheckError && (
          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-300">
            {walletCheckError}
          </div>
        )}

        {preflight && (
          <div
            className={`rounded-xl border p-4 text-xs ${
              preflight.isRentExemptReady
                ? "border-emerald-500/35 bg-emerald-500/10"
                : "border-amber-500/40 bg-amber-500/10"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {preflight.isRentExemptReady ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1.5 flex-1">
                <div className="font-semibold text-slate-100">
                  {preflight.isRentExemptReady
                    ? `Ready for Atomic 0.25% Fee Splits on ${preflight.env.toUpperCase()}`
                    : `Action Required Before First Live v1 /prepare on ${preflight.env.toUpperCase()}`}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 font-mono text-[11px]">
                  <div className="rounded bg-obsidian/70 px-2.5 py-1.5">
                    <span className="text-slate-400">Balance: </span>
                    <span className="text-white">
                      {formatRawTokenAmount(preflight.balanceLamports, 9, 6)} SOL
                    </span>
                  </div>
                  <div className="rounded bg-obsidian/70 px-2.5 py-1.5">
                    <span className="text-slate-400">Rent-Exempt Min (0B): </span>
                    <span className="text-cyan-300">
                      {preflight.rentExemptMinLamports.toLocaleString()} lamports
                    </span>
                  </div>
                  <div className="rounded bg-obsidian/70 px-2.5 py-1.5">
                    <span className="text-slate-400">Shortfall: </span>
                    <span
                      className={
                        preflight.shortfallLamports === 0
                          ? "text-emerald-300"
                          : "text-amber-300"
                      }
                    >
                      {formatRawTokenAmount(preflight.shortfallLamports, 9, 6)} SOL
                    </span>
                  </div>
                </div>
                {!preflight.isRentExemptReady && (
                  <p className="text-amber-200/90 leading-relaxed">
                    Per MultiHopper Pricing docs, your registered rewards wallet must already hold at least{" "}
                    <code>getMinimumBalanceForRentExemption(0)</code> lamports so small atomic fee splits can credit it without triggering{" "}
                    <code>MH_091</code>. On devnet, fund it free with{" "}
                    <code>solana airdrop</code>.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Build & Route Challenge Qualification & Earnings Modeler */}
      <div className="rounded-xl border border-borderSubtle bg-surface/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              Build &amp; Route Challenge · Qualification &amp; Revenue Modeler
            </h3>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] border ${
              projection.qualifiesForPrize
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-amber-500/40 bg-amber-500/15 text-amber-300"
            }`}
          >
            {projection.qualifiesForPrize
              ? "MEETS $100K MAINNET THRESHOLD"
              : `$${projection.shortfallToQualifyUsd.toLocaleString()} TO QUALIFY`}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label className="flex justify-between text-xs text-slate-400">
              <span>Your Qualifying Mainnet Volume (USD)</span>
              <span className="font-mono text-white">
                ${yourVolumeUsd.toLocaleString()}
              </span>
            </label>
            <input
              type="range"
              min={0}
              max={5_000_000}
              step={25_000}
              value={yourVolumeUsd}
              onChange={(e) => setYourVolumeUsd(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
            <div className="flex justify-between font-mono text-[10px] text-slate-500">
              <span>$0</span>
              <span>$100k min</span>
              <span>$1M</span>
              <span>$5M</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex justify-between text-xs text-slate-400">
              <span>All Entrants Combined Volume (USD)</span>
              <span className="font-mono text-white">
                ${combinedVolumeUsd.toLocaleString()}
              </span>
            </label>
            <input
              type="range"
              min={2_000_000}
              max={20_000_000}
              step={400_000}
              value={combinedVolumeUsd}
              onChange={(e) => setCombinedVolumeUsd(Number(e.target.value))}
              className="w-full accent-cyan-500"
            />
            <div className="flex justify-between font-mono text-[10px] text-slate-500">
              <span>$2M ($5k pool)</span>
              <span>$10M ($25k)</span>
              <span>$20M ($50k cap)</span>
            </div>
          </div>
        </div>

        {/* Qualification Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] font-mono text-slate-400">
            <span>Prize Qualification Floor ($100,000 production mainnet volume)</span>
            <span>{projection.qualifyingProgressPct.toFixed(0)}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-obsidian overflow-hidden border border-borderSubtle">
            <div
              className={`h-full transition-all ${
                projection.qualifiesForPrize ? "bg-emerald-500" : "bg-amber-500"
              }`}
              style={{ width: `${projection.qualifyingProgressPct}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
            <div className="text-emerald-300/80 flex items-center gap-1">
              <TrendingUp className="h-3.5 w-3.5" />
              Ongoing Rev Share
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-300 tabular-nums">
              ${projection.integratorRevenueUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </div>
            <div className="text-[10px] text-emerald-200/70">
              0.25% uncapped, permanent
            </div>
          </div>
          <div className="rounded-lg border border-borderSubtle bg-obsidian p-3">
            <div className="text-slate-400">Funded Pool</div>
            <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              ${projection.totalFundedPoolUsd.toLocaleString()}
            </div>
            <div className="text-[10px] text-slate-500">$5k base → $50k cap</div>
          </div>
          <div className="rounded-lg border border-borderSubtle bg-obsidian p-3">
            <div className="text-slate-400">1st Place (60%)</div>
            <div className="mt-1 font-mono text-lg font-bold text-cyan-300 tabular-nums">
              ${projection.rankPrizesUsd.first.toLocaleString()}
            </div>
            <div className="text-[10px] text-slate-500">Top-up on rev share</div>
          </div>
          <div className="rounded-lg border border-borderSubtle bg-obsidian p-3">
            <div className="text-slate-400">2nd / 3rd (25% / 15%)</div>
            <div className="mt-1 font-mono text-sm font-bold text-violet-300 tabular-nums">
              ${projection.rankPrizesUsd.second.toLocaleString()} / $
              {projection.rankPrizesUsd.third.toLocaleString()}
            </div>
            <div className="text-[10px] text-slate-500">Requires ≥ $100k vol</div>
          </div>
        </div>
      </div>
    </div>
  );
}
