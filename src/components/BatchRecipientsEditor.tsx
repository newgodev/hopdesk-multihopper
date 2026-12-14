"use client";

import React from "react";
import { Users, Upload, Plus, Trash2, AlertTriangle, CheckCircle2 } from "lucide-react";
import {
  parseBatchDestinationsCsv,
  validateSolanaAddress,
} from "@/lib/multihopper/validation";
import { formatRawTokenAmount } from "@/lib/multihopper/pricing";

export interface RecipientEntry {
  id: string;
  address: string;
  amountTokens: string;
  label: string;
}

interface BatchRecipientsEditorProps {
  mode: "single" | "multi";
  onModeChange: (mode: "single" | "multi") => void;
  singleRecipient: string;
  onSingleRecipientChange: (addr: string) => void;
  recipients: RecipientEntry[];
  onRecipientsChange: (rows: RecipientEntry[]) => void;
  maxDestinations: number;
  tokenSymbol: string;
  tokenDecimals: number;
  isNativeSol: boolean;
  feeMode: "v1" | "v2";
}

const SAMPLE_USDC_PAYROLL_CSV = `wallet,amount,label
7pBqizvE8vQZ29F49NWSu9cho3s7M9SqJyNN1UoQyQ2u,2500,Protocol Eng
3UdgSTpcUbiBSmgdPBiVHRMbcDS731kMT6bAQQZgE3c4,1800,Security Audit
DQTf1yf1YM4B48PqJyQ53SEWGDM6ib4YBV7P3wm2MCxj,1200,Design Lead`;

const SAMPLE_SOL_PAYROLL_CSV = `wallet,amount,label
7pBqizvE8vQZ29F49NWSu9cho3s7M9SqJyNN1UoQyQ2u,1.5,Protocol Eng
3UdgSTpcUbiBSmgdPBiVHRMbcDS731kMT6bAQQZgE3c4,0.8,Security Audit
DQTf1yf1YM4B48PqJyQ53SEWGDM6ib4YBV7P3wm2MCxj,0.5,Design Lead`;

export function BatchRecipientsEditor({
  mode,
  onModeChange,
  singleRecipient,
  onSingleRecipientChange,
  recipients,
  onRecipientsChange,
  maxDestinations,
  tokenSymbol,
  tokenDecimals,
  isNativeSol,
  feeMode,
}: BatchRecipientsEditorProps) {
  const [csvOpen, setCsvOpen] = React.useState(false);
  const [csvInput, setCsvInput] = React.useState("");
  const [csvErrors, setCsvErrors] = React.useState<string[]>([]);

  const sampleCsv = isNativeSol ? SAMPLE_SOL_PAYROLL_CSV : SAMPLE_USDC_PAYROLL_CSV;

  const singleCheck = React.useMemo(
    () =>
      singleRecipient.trim()
        ? validateSolanaAddress(singleRecipient)
        : { valid: true, onCurve: true },
    [singleRecipient]
  );

  const parsedMulti = React.useMemo(() => {
    const csvLines = recipients
      .filter((r) => r.address.trim() || r.amountTokens.trim())
      .map((r) => `${r.address.trim()},${r.amountTokens.trim()},${r.label.trim()}`)
      .join("\n");
    return parseBatchDestinationsCsv(csvLines, tokenDecimals, {
      maxDestinations,
      isNativeSol,
      feeMode,
    });
  }, [recipients, tokenDecimals, maxDestinations, isNativeSol, feeMode]);

  function handleImportCsv() {
    const parsed = parseBatchDestinationsCsv(csvInput, tokenDecimals, {
      maxDestinations,
      isNativeSol,
      feeMode,
    });
    setCsvErrors(parsed.errors);
    if (parsed.rows.length > 0 && parsed.errors.length === 0) {
      onRecipientsChange(
        parsed.rows.map((r, i) => ({
          id: `csv_${Date.now()}_${i}`,
          address: r.address,
          amountTokens: r.amountTokens,
          label: r.label ?? "",
        }))
      );
      setCsvOpen(false);
      setCsvInput("");
    }
  }

  function addRow() {
    onRecipientsChange([
      ...recipients,
      { id: `row_${Date.now()}_${recipients.length}`, address: "", amountTokens: "", label: "" },
    ]);
  }

  function removeRow(id: string) {
    if (recipients.length <= 1) return;
    onRecipientsChange(recipients.filter((r) => r.id !== id));
  }

  function updateRow(id: string, patch: Partial<RecipientEntry>) {
    onRecipientsChange(
      recipients.map((r) => (r.id === id ? { ...r, ...patch } : r))
    );
  }

  return (
    <div className="rounded-xl border border-borderSubtle bg-surface/85 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-violet-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Destination &amp; Multi-Send Dispersion
          </h3>
        </div>
        <div className="inline-flex rounded-lg border border-borderSubtle bg-obsidian p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onModeChange("single")}
            className={`rounded-md px-3 py-1 font-medium transition ${
              mode === "single"
                ? "bg-panel text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Single Recipient
          </button>
          <button
            type="button"
            onClick={() => onModeChange("multi")}
            className={`rounded-md px-3 py-1 font-medium transition ${
              mode === "multi"
                ? "bg-violet-600/25 text-violet-200 border border-violet-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Multi-Send (up to {maxDestinations})
          </button>
        </div>
      </div>

      {mode === "single" ? (
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-400">
            Recipient Solana Wallet (must be regular on-curve address)
          </label>
          <input
            type="text"
            value={singleRecipient}
            onChange={(e) => onSingleRecipientChange(e.target.value)}
            placeholder="e.g. 7pBqizvE8vQZ29F49NWSu9cho3s7M9SqJyNN1UoQyQ2u"
            className="w-full rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
          />
          {singleRecipient.trim() && !singleCheck.valid && (
            <p className="flex items-center gap-1.5 text-xs text-rose-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              {singleCheck.error}
            </p>
          )}
          {singleRecipient.trim() && singleCheck.valid && !singleCheck.onCurve && (
            <p className="flex items-center gap-1.5 text-xs text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              Warning: off-curve PDA/program address. Standard routes require a regular recipient wallet.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-400">
              <span>
                Valid rows:{" "}
                <strong className="font-mono text-slate-200">
                  {parsedMulti.rows.length}/{maxDestinations}
                </strong>
              </span>
              <span>·</span>
              <span>
                Total Batch:{" "}
                <strong className="font-mono text-emerald-300 tabular-nums">
                  {formatRawTokenAmount(parsedMulti.totalRaw, tokenDecimals)}{" "}
                  {tokenSymbol}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCsvInput(sampleCsv);
                  setCsvOpen(true);
                  setCsvErrors([]);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-panel px-2.5 py-1 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-white"
              >
                <Upload className="h-3.5 w-3.5" />
                CSV Import / Demo Payroll
              </button>
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Wallet
              </button>
            </div>
          </div>

          {csvOpen && (
            <div className="rounded-lg border border-cyan-500/35 bg-obsidian p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-cyan-300">
                  Paste CSV (`wallet,amount,optional_label`)
                </span>
                <button
                  type="button"
                  onClick={() => setCsvOpen(false)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Close
                </button>
              </div>
              <textarea
                rows={5}
                value={csvInput}
                onChange={(e) => setCsvInput(e.target.value)}
                className="w-full rounded border border-borderSubtle bg-surface p-2 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                placeholder={sampleCsv}
              />
              {csvErrors.length > 0 && (
                <div className="rounded bg-rose-500/10 p-2 text-xs text-rose-300 border border-rose-500/30 space-y-1">
                  {csvErrors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleImportCsv}
                  className="rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  Validate &amp; Apply Batch
                </button>
              </div>
            </div>
          )}

          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {recipients.map((row, idx) => (
              <div
                key={row.id}
                className="grid grid-cols-12 items-center gap-2 rounded-lg border border-borderSubtle/80 bg-obsidian/80 p-2"
              >
                <span className="col-span-1 text-center font-mono text-[11px] text-slate-500">
                  #{idx + 1}
                </span>
                <input
                  type="text"
                  value={row.address}
                  onChange={(e) => updateRow(row.id, { address: e.target.value })}
                  placeholder="Solana wallet address"
                  className="col-span-6 sm:col-span-5 rounded border border-borderSubtle bg-surface px-2 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={row.amountTokens}
                  onChange={(e) =>
                    updateRow(row.id, { amountTokens: e.target.value })
                  }
                  placeholder={`Amount (${tokenSymbol})`}
                  className="col-span-3 sm:col-span-2 rounded border border-borderSubtle bg-surface px-2 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={row.label}
                  onChange={(e) => updateRow(row.id, { label: e.target.value })}
                  placeholder="Memo"
                  className="hidden sm:block sm:col-span-3 rounded border border-borderSubtle bg-surface px-2 py-1.5 text-xs text-slate-300 focus:border-cyan-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => removeRow(row.id)}
                  disabled={recipients.length <= 1}
                  aria-label="Remove recipient"
                  className="col-span-2 sm:col-span-1 flex justify-center text-slate-500 hover:text-rose-400 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {parsedMulti.errors.length > 0 ? (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-300 space-y-1">
              {parsedMulti.errors.slice(0, 4).map((e, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>{e}</span>
                </div>
              ))}
            </div>
          ) : parsedMulti.rows.length > 0 ? (
            <div className="flex items-center gap-1.5 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              All {parsedMulti.rows.length} destinations passed Base58, deduplication &amp; BigInt sum validation.
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
