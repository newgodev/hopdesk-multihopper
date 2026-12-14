"use client";

import React from "react";
import type { CustomHopSpec, V2RevolverConfig } from "@/lib/multihopper/types";

export interface RouteTopologySvgProps {
  engine: "v2" | "v1-easy" | "v1-custom";
  tokenSymbol: string;
  amountDisplay: string;
  hopsCount: number;
  arrivalSeconds: number;
  destinationCount: number;
  customHops?: CustomHopSpec[];
  revolver?: V2RevolverConfig | null;
  trmEnabled: boolean;
  activeHopIndex?: number; // -1 = preview, 0..N = live executing
}

function formatDurationShort(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1)}h`;
  return `${(sec / 86400).toFixed(1)}d`;
}

export function RouteTopologySvg({
  engine,
  tokenSymbol,
  amountDisplay,
  hopsCount,
  arrivalSeconds,
  destinationCount,
  customHops,
  revolver,
  trmEnabled,
  activeHopIndex = -1,
}: RouteTopologySvgProps) {
  const displayHops = React.useMemo(() => {
    if (engine === "v1-custom" && customHops && customHops.length > 0) {
      return customHops.map((h, i) => ({
        index: i,
        label: "bundle" in h ? `bundle:${h.bundle}` : `${h.wallet.slice(0, 4)}…${h.wallet.slice(-4)}`,
        sub: formatDurationShort(h.waitSeconds),
        waitSeconds: h.waitSeconds,
        category: "bundle" in h ? h.bundle : "wallet",
      }));
    }
    const count = Math.max(1, Math.min(10, hopsCount));
    const perHop = Math.max(20, Math.round(arrivalSeconds / count));
    return Array.from({ length: count }, (_, i) => ({
      index: i,
      label: engine === "v2" ? `Keeper Hop ${i + 1}` : `Auto Hop ${i + 1}`,
      sub: `~${formatDurationShort(perHop)}`,
      waitSeconds: perHop,
      category: "auto",
    }));
  }, [engine, customHops, hopsCount, arrivalSeconds]);

  const width = 920;
  const height = 270;
  const startX = 76;
  const vaultX = 212;
  const endX = 836;
  const hopSpanStart = 328;
  const hopSpanEnd = 716;
  const hopCountShown = Math.min(displayHops.length, 6);
  const shownHops =
    displayHops.length <= 6
      ? displayHops
      : [
          ...displayHops.slice(0, 4),
          {
            index: -99,
            label: `+${displayHops.length - 5} hops`,
            sub: "sequenced",
            waitSeconds: 0,
            category: "ellipsis",
          },
          displayHops[displayHops.length - 1]!,
        ];

  const hopPositions = shownHops.map((hop, idx) => {
    const t = hopCountShown <= 1 ? 0.5 : idx / (shownHops.length - 1);
    return {
      ...hop,
      x: hopSpanStart + t * (hopSpanEnd - hopSpanStart),
      y: idx % 2 === 0 ? 104 : 158,
    };
  });

  const totalWait = Math.max(
    1,
    displayHops.reduce((acc, h) => acc + h.waitSeconds, 0)
  );

  return (
    <div className="w-full min-w-0 overflow-hidden rounded-xl border border-borderSubtle bg-surface/90 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            2D On-Chain Route Topology &amp; Timing Schedule
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
          <span className="rounded bg-panel px-2 py-0.5 text-cyan-300 border border-cyan-500/20">
            {engine === "v2"
              ? "SOLANA v2 ONE-PAYMENT"
              : engine === "v1-custom"
                ? "SOLANA v1 CUSTOM ROUTE"
                : "SOLANA v1 EASY ROUTE"}
          </span>
          <span className="rounded bg-panel px-2 py-0.5 border border-borderSubtle">
            Non-Custodial · No Pooling
          </span>
          <span
            className={`rounded px-2 py-0.5 border ${
              trmEnabled
                ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                : "bg-amber-500/10 text-amber-300 border-amber-500/30"
            }`}
          >
            {trmEnabled ? "TRM Gate: ENFORCED ON-CHAIN" : "Devnet Test Mode"}
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[680px]"
          role="img"
          aria-label="MultiHopper 2D route topology diagram"
        >
          <defs>
            <linearGradient id="pipeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="50%" stopColor="#06b6d4" />
              <stop offset="100%" stopColor="#8b5cf6" />
            </linearGradient>
            <pattern
              id="svgGrid"
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="#182233"
                strokeWidth="0.7"
              />
            </pattern>
          </defs>

          <rect width={width} height={height} rx="10" fill="#090d14" />
          <rect width={width} height={height} rx="10" fill="url(#svgGrid)" />

          {/* Edge: Source -> Vault/Intake */}
          <path
            d={`M ${startX + 42} 130 L ${vaultX - 46} 130`}
            stroke="url(#pipeGrad)"
            strokeWidth="2.5"
            strokeDasharray="6 6"
            className="animate-flow-dash"
            fill="none"
          />

          {/* Edge: Vault -> First Hop */}
          {hopPositions.length > 0 && (
            <path
              d={`M ${vaultX + 46} 130 C ${vaultX + 78} 130, ${
                hopPositions[0]!.x - 42
              } ${hopPositions[0]!.y}, ${hopPositions[0]!.x - 32} ${
                hopPositions[0]!.y
              }`}
              stroke="url(#pipeGrad)"
              strokeWidth="2.5"
              strokeDasharray="6 6"
              className="animate-flow-dash"
              fill="none"
            />
          )}

          {/* Edges between hops */}
          {hopPositions.map((hop, idx) => {
            const next = hopPositions[idx + 1];
            if (!next) return null;
            const midX = (hop.x + next.x) / 2;
            const completed = activeHopIndex >= 0 && idx < activeHopIndex;
            return (
              <path
                key={`edge-${idx}`}
                d={`M ${hop.x + 32} ${hop.y} C ${midX} ${hop.y}, ${midX} ${next.y}, ${next.x - 32} ${next.y}`}
                stroke={completed ? "#10b981" : "#06b6d4"}
                strokeWidth={completed ? "3" : "2"}
                strokeDasharray={completed ? undefined : "5 5"}
                className={completed ? undefined : "animate-flow-dash"}
                fill="none"
                opacity={completed ? 1 : 0.78}
              />
            );
          })}

          {/* Edges from last hop -> Destination(s) */}
          {hopPositions.length > 0 &&
            (() => {
              const last = hopPositions[hopPositions.length - 1]!;
              const fanCount = Math.min(destinationCount, 4);
              const offsets =
                fanCount === 1
                  ? [0]
                  : fanCount === 2
                    ? [-22, 22]
                    : fanCount === 3
                      ? [-26, 0, 26]
                      : [-30, -10, 10, 30];
              return offsets.map((dy, i) => (
                <g key={`fan-${i}`}>
                  <path
                    d={`M ${last.x + 34} ${last.y} C ${last.x + 68} ${last.y}, ${
                      endX - 86
                    } ${130 + dy}, ${endX - 50} ${130 + dy}`}
                    stroke="#8b5cf6"
                    strokeWidth="2"
                    strokeDasharray="5 5"
                    className="animate-flow-dash"
                    fill="none"
                    opacity="0.88"
                  />
                  <circle cx={endX - 50} cy={130 + dy} r="2.6" fill="#a78bfa" />
                </g>
              ));
            })()}

          {/* Node 1: Source Wallet */}
          <g transform={`translate(${startX}, 130)`}>
            <rect
              x="-52"
              y="-34"
              width="104"
              height="68"
              rx="10"
              fill="#0f1726"
              stroke="#10b981"
              strokeWidth="1.5"
            />
            <text
              x="0"
              y="-10"
              textAnchor="middle"
              fill="#6ee7b7"
              fontSize="10"
              fontFamily="monospace"
              fontWeight="600"
            >
              ORIGIN
            </text>
            <text
              x="0"
              y="9"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize={amountDisplay.length > 10 ? "9" : "11"}
              fontFamily="monospace"
              fontWeight="600"
            >
              {amountDisplay.length > 14
                ? `${amountDisplay.slice(0, 13)}…`
                : amountDisplay}
            </text>
            <text
              x="0"
              y="24"
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="9"
              fontFamily="monospace"
            >
              {tokenSymbol}
            </text>
          </g>

          {/* Node 2: Program Vault + TRM Gate */}
          <g transform={`translate(${vaultX}, 130)`}>
            <rect
              x="-48"
              y="-40"
              width="96"
              height="80"
              rx="10"
              fill="#111a2b"
              stroke={trmEnabled ? "#10b981" : "#f59e0b"}
              strokeWidth="1.5"
            />
            <text
              x="0"
              y="-18"
              textAnchor="middle"
              fill="#38bdf8"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="600"
            >
              {engine === "v2" ? "PROGRAM INTAKE" : "VAULT + T2022"}
            </text>
            <text
              x="0"
              y="0"
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="10"
              fontFamily="monospace"
            >
              1:1 Locked
            </text>
            <rect
              x="-38"
              y="10"
              width="76"
              height="20"
              rx="5"
              fill={trmEnabled ? "#064e3b" : "#451a03"}
            />
            <text
              x="0"
              y="23"
              textAnchor="middle"
              fill={trmEnabled ? "#6ee7b7" : "#fcd34d"}
              fontSize="9"
              fontFamily="monospace"
              fontWeight="600"
            >
              {trmEnabled ? "TRM SCREEN" : "TEST GATE"}
            </text>
          </g>

          {/* Intermediate Hop Nodes */}
          {hopPositions.map((hop, idx) => {
            const isDone = activeHopIndex >= 0 && idx < activeHopIndex;
            const isCurrent = activeHopIndex === idx;
            const strokeColor = isDone
              ? "#10b981"
              : isCurrent
                ? "#f59e0b"
                : hop.category === "cex" || hop.category === "exchanges"
                  ? "#38bdf8"
                  : hop.category === "kol"
                    ? "#c084fc"
                    : hop.category === "contracts"
                      ? "#fbbf24"
                      : "#334155";
            return (
              <g key={`hop-${idx}`} transform={`translate(${hop.x}, ${hop.y})`}>
                <rect
                  x="-34"
                  y="-24"
                  width="68"
                  height="48"
                  rx="8"
                  fill="#0f1726"
                  stroke={strokeColor}
                  strokeWidth={isCurrent ? "2.2" : "1.4"}
                />
                <text
                  x="0"
                  y="-6"
                  textAnchor="middle"
                  fill="#f1f5f9"
                  fontSize="9"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  {hop.label.slice(0, 12)}
                </text>
                <text
                  x="0"
                  y="11"
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  wait {hop.sub}
                </text>
              </g>
            );
          })}

          {/* Final Destination / Dispersion Node */}
          <g transform={`translate(${endX}, 130)`}>
            <rect
              x="-48"
              y="-42"
              width="96"
              height="84"
              rx="10"
              fill="#141329"
              stroke="#8b5cf6"
              strokeWidth="1.6"
            />
            <text
              x="0"
              y="-20"
              textAnchor="middle"
              fill="#c4b5fd"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="600"
            >
              {destinationCount > 1
                ? "DISPERSION"
                : revolver
                  ? "REVOLVER"
                  : "RECIPIENT"}
            </text>
            <text
              x="0"
              y="0"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="11"
              fontFamily="monospace"
              fontWeight="700"
            >
              {destinationCount > 1
                ? `${destinationCount} Wallets`
                : revolver
                  ? `${revolver.fragments} Splits`
                  : "1 Wallet"}
            </text>
            <text
              x="0"
              y="18"
              textAnchor="middle"
              fill="#a78bfa"
              fontSize="8.5"
              fontFamily="monospace"
            >
              {revolver
                ? `${revolver.minGapSeconds}-${revolver.maxGapSeconds}s gap`
                : `ETA ${formatDurationShort(arrivalSeconds)}`}
            </text>
            <text
              x="0"
              y="32"
              textAnchor="middle"
              fill="#6ee7b7"
              fontSize="8"
              fontFamily="monospace"
            >
              0.25% rev-share
            </text>
          </g>

          {/* Bottom Timing Gantt Strip */}
          <g transform="translate(24, 224)">
            <text
              x="0"
              y="-4"
              fill="#64748b"
              fontSize="9"
              fontFamily="monospace"
            >
              TIMING SCHEDULE (t=0s → t={formatDurationShort(totalWait)})
            </text>
            <rect
              x="0"
              y="4"
              width={width - 48}
              height="16"
              rx="4"
              fill="#0c121e"
              stroke="#1f2a3d"
            />
            {(() => {
              let offsetX = 0;
              const barTotalW = width - 48;
              return displayHops.map((h, i) => {
                const segW = Math.max(
                  14,
                  (h.waitSeconds / totalWait) * barTotalW
                );
                const x = offsetX;
                offsetX += segW;
                const colors = [
                  "#059669",
                  "#0891b2",
                  "#0284c7",
                  "#4f46e5",
                  "#7c3aed",
                ];
                return (
                  <g key={`gantt-${i}`}>
                    <rect
                      x={Math.min(x, barTotalW - 4)}
                      y="5"
                      width={Math.max(2, Math.min(segW - 2, barTotalW - x))}
                      height="14"
                      rx="3"
                      fill={colors[i % colors.length]}
                      opacity="0.72"
                    />
                  </g>
                );
              });
            })()}
          </g>
        </svg>
      </div>
    </div>
  );
}
