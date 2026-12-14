"use client";

import React from "react";
import {
  Waypoints,
  Plus,
  Trash2,
  BookmarkPlus,
  AlertTriangle,
  CheckCircle2,
  Library,
  Sparkles,
} from "lucide-react";
import { HOP_BUNDLES } from "@/lib/multihopper/constants";
import { validateCustomRoute } from "@/lib/multihopper/validation";
import type {
  CustomHopSpec,
  HopBundleId,
  HopLibraryWallet,
  MultiHopperEnv,
  RouteTemplate,
} from "@/lib/multihopper/types";

interface CustomRouteDesignerProps {
  env: MultiHopperEnv;
  mode: "single" | "multi";
  sourceOwner?: string;
  recipientWallet?: string;
  destinationWallets: string[];
  hops: CustomHopSpec[];
  onHopsChange: (hops: CustomHopSpec[]) => void;
  selectedTemplateId: number | null;
  onSelectTemplate: (template: RouteTemplate | null) => void;
  libraryWallets: HopLibraryWallet[];
  libraryNotice?: string | null;
  templates: RouteTemplate[];
  onSaveTemplate: (name: string, description: string) => Promise<void>;
  onDeleteTemplate: (id: number) => Promise<void>;
  templateError?: string | null;
  liveKeyConnected: boolean;
}

const DEVNET_SAMPLE_WALLET_HOPS: CustomHopSpec[] = [
  { wallet: "64CuV85HHCydAwxQMoXwZ9HXoyw5qE65NkiJxCtuFErF", waitSeconds: 60 },
  { wallet: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", waitSeconds: 120 },
  { wallet: "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", waitSeconds: 180 },
];

export function CustomRouteDesigner({
  env,
  mode,
  sourceOwner,
  recipientWallet,
  destinationWallets,
  hops,
  onHopsChange,
  selectedTemplateId,
  onSelectTemplate,
  libraryWallets,
  libraryNotice,
  templates,
  onSaveTemplate,
  onDeleteTemplate,
  templateError,
  liveKeyConnected,
}: CustomRouteDesignerProps) {
  const [templateName, setTemplateName] = React.useState("");
  const [templateDesc, setTemplateDesc] = React.useState("");
  const [savingTpl, setSavingTpl] = React.useState(false);
  const [showLibrary, setShowLibrary] = React.useState(false);

  const validation = React.useMemo(
    () =>
      validateCustomRoute({
        hops,
        mode,
        env,
        sourceOwner,
        recipientWallet,
        destinationWallets,
      }),
    [hops, mode, env, sourceOwner, recipientWallet, destinationWallets]
  );

  function updateHopsAndDetachTemplate(next: CustomHopSpec[]) {
    if (selectedTemplateId !== null) {
      onSelectTemplate(null);
    }
    onHopsChange(next);
  }

  function addBundleHop(bundle: HopBundleId = "cex") {
    if (hops.length >= 10) return;
    if (env === "devnet") {
      updateHopsAndDetachTemplate([...hops, { wallet: "", waitSeconds: 120 }]);
      return;
    }
    updateHopsAndDetachTemplate([...hops, { bundle, waitSeconds: 180 }]);
  }

  function addWalletHop(address = "") {
    if (hops.length >= 10) return;
    updateHopsAndDetachTemplate([...hops, { wallet: address, waitSeconds: 180 }]);
  }

  function updateHop(index: number, next: CustomHopSpec) {
    updateHopsAndDetachTemplate(hops.map((h, i) => (i === index ? next : h)));
  }

  function removeHop(index: number) {
    if (hops.length <= 2) return;
    updateHopsAndDetachTemplate(hops.filter((_, i) => i !== index));
  }

  async function handleSaveTemplate() {
    if (!templateName.trim()) return;
    setSavingTpl(true);
    try {
      await onSaveTemplate(templateName.trim(), templateDesc.trim());
      setTemplateName("");
      setTemplateDesc("");
    } finally {
      setSavingTpl(false);
    }
  }

  const hasDevnetBundles =
    env === "devnet" && hops.some((h) => "bundle" in h);

  return (
    <div className="rounded-xl border border-borderSubtle bg-surface/85 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Waypoints className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Custom Route Studio &amp; Hop Library
          </h3>
          {selectedTemplateId !== null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] text-cyan-200">
              Using routeTemplateId #{selectedTemplateId}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasDevnetBundles && (
            <button
              type="button"
              onClick={() => updateHopsAndDetachTemplate(DEVNET_SAMPLE_WALLET_HOPS)}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/25"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Use Explicit Devnet Wallets
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLibrary((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-borderSubtle bg-panel px-2.5 py-1 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-white"
          >
            <Library className="h-3.5 w-3.5 text-cyan-400" />
            {showLibrary ? "Hide" : "Browse"} Hop Library ({libraryWallets.length})
          </button>
          <button
            type="button"
            onClick={() => addBundleHop("mix")}
            disabled={hops.length >= 10}
            className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Hop
          </button>
        </div>
      </div>

      {/* Hop rows */}
      <div className="space-y-2">
        {hops.map((hop, idx) => {
          const isBundle = "bundle" in hop;
          return (
            <div
              key={idx}
              className="grid grid-cols-12 items-center gap-2 rounded-lg border border-borderSubtle/80 bg-obsidian/80 p-2.5"
            >
              <div className="col-span-2 sm:col-span-1 font-mono text-xs text-slate-400">
                H{idx + 1}
              </div>

              <div className="col-span-10 sm:col-span-3">
                <select
                  value={isBundle ? "bundle" : "wallet"}
                  onChange={(e) => {
                    if (e.target.value === "bundle") {
                      updateHop(idx, { bundle: "cex", waitSeconds: hop.waitSeconds });
                    } else {
                      updateHop(idx, { wallet: "", waitSeconds: hop.waitSeconds });
                    }
                  }}
                  className="w-full rounded border border-borderSubtle bg-surface px-2 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="bundle" disabled={env === "devnet"}>
                    Library Bundle {env === "devnet" ? "(Mainnet Only)" : "(Mainnet)"}
                  </option>
                  <option value="wallet">Custom Wallet Address</option>
                </select>
              </div>

              <div className="col-span-8 sm:col-span-5">
                {isBundle ? (
                  <select
                    value={hop.bundle}
                    onChange={(e) =>
                      updateHop(idx, {
                        bundle: e.target.value as HopBundleId,
                        waitSeconds: hop.waitSeconds,
                      })
                    }
                    className="w-full rounded border border-borderSubtle bg-surface px-2 py-1.5 font-mono text-xs text-cyan-200 focus:border-cyan-500 focus:outline-none"
                  >
                    {HOP_BUNDLES.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.id} — {b.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={hop.wallet}
                    onChange={(e) =>
                      updateHop(idx, {
                        wallet: e.target.value,
                        waitSeconds: hop.waitSeconds,
                      })
                    }
                    placeholder="Solana wallet address"
                    className="w-full rounded border border-borderSubtle bg-surface px-2 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  />
                )}
              </div>

              <div className="col-span-3 sm:col-span-2 flex items-center gap-1">
                <input
                  type="number"
                  min={20}
                  max={2592000}
                  value={hop.waitSeconds}
                  onChange={(e) => {
                    const waitSeconds = Math.max(20, Number(e.target.value) || 20);
                    updateHop(
                      idx,
                      isBundle
                        ? { bundle: hop.bundle, waitSeconds }
                        : { wallet: hop.wallet, waitSeconds }
                    );
                  }}
                  className="w-full rounded border border-borderSubtle bg-surface px-2 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
                />
                <span className="text-[10px] font-mono text-slate-500">s</span>
              </div>

              <button
                type="button"
                onClick={() => removeHop(idx)}
                disabled={hops.length <= 2}
                aria-label={`Remove hop ${idx + 1}`}
                className="col-span-1 flex justify-center text-slate-500 hover:text-rose-400 disabled:opacity-30"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* MH_018 preflight validation */}
      {validation.valid ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4" />
            Passed MH_018 route preflight ({validation.onChainHopCount} on-chain hops)
          </span>
          <span className="font-mono">
            Total wait: {validation.totalWaitSeconds}s
          </span>
        </div>
      ) : (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-300 space-y-1">
          {validation.errors.map((err, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{err}</span>
            </div>
          ))}
        </div>
      )}

      {/* Hop Library Drawer */}
      {showLibrary && (
        <div className="rounded-lg border border-cyan-500/30 bg-obsidian p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-cyan-300">
              Vetted Hop Library Wallets (click to append as explicit hop)
            </span>
          </div>
          {libraryNotice && (
            <p className="text-[11px] text-amber-300/90">{libraryNotice}</p>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-52 overflow-y-auto pr-1">
            {libraryWallets.slice(0, 20).map((w) => (
              <button
                key={w.address}
                type="button"
                onClick={() => addWalletHop(w.address)}
                className="flex items-center justify-between rounded-md border border-borderSubtle bg-surface px-2.5 py-2 text-left hover:border-cyan-500/50"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-slate-200">
                    {w.label}
                  </div>
                  <div className="truncate font-mono text-[10px] text-slate-500">
                    {w.address}
                  </div>
                </div>
                <div className="ml-2 flex flex-col items-end gap-1 shrink-0">
                  <span className="rounded bg-panel px-1.5 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                    {w.category}
                  </span>
                  {!w.canEndRoute && (
                    <span className="text-[9px] font-mono text-amber-400">
                      middle-only
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Route Templates Save & Load */}
      <div className="border-t border-borderSubtle pt-3 space-y-2.5">
        {templateError && (
          <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-300">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{templateError}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            placeholder="Template name (e.g. dao-payroll-3hop)"
            className="flex-1 min-w-[180px] rounded-md border border-borderSubtle bg-obsidian px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
          <input
            type="text"
            value={templateDesc}
            onChange={(e) => setTemplateDesc(e.target.value)}
            placeholder="Optional description"
            className="flex-1 min-w-[160px] rounded-md border border-borderSubtle bg-obsidian px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!liveKeyConnected || !validation.valid || !templateName.trim() || savingTpl}
            onClick={handleSaveTemplate}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600/80 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
            title={
              liveKeyConnected
                ? "Save route template via POST /api/v1/route-templates"
                : "Connect a live API key to persist templates on MultiHopper"
            }
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            {savingTpl ? "Saving…" : "Save Template"}
          </button>
        </div>

        {templates.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {templates.map((tpl) => {
              const isSelected = selectedTemplateId === tpl.id;
              return (
                <div
                  key={tpl.id}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
                    isSelected
                      ? "border-cyan-500/60 bg-cyan-500/15"
                      : "border-borderSubtle bg-panel"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectTemplate(tpl)}
                    className="font-mono text-cyan-300 hover:underline"
                    title="Bind this saved routeTemplateId to your next estimate & transfer"
                  >
                    #{tpl.id} {tpl.name} ({tpl.route.hops.length}h)
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteTemplate(tpl.id)}
                    className="text-slate-500 hover:text-rose-400"
                    aria-label={`Delete template ${tpl.name}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
