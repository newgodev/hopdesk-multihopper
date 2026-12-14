"use client";

import React from "react";
import { useConnection, useWallet } from "./SolanaWalletProvider";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  KeyRound,
  Layers,
  Loader2,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Wallet,
  Webhook,
  X,
} from "lucide-react";
import {
  MULTIHOPPER_DASHBOARDS,
  SOLANA_NATIVE_MINT,
  TOKEN_PRESETS,
} from "@/lib/multihopper/constants";
import {
  formatRawTokenAmount,
  parseTokenAmountToRaw,
  simulateV2Estimate,
} from "@/lib/multihopper/pricing";
import {
  generateExternalId,
  parseBatchDestinationsCsv,
  validateCustomRoute,
  validateRevolverConfig,
  validateSolanaAddress,
} from "@/lib/multihopper/validation";
import {
  buildV2OnePaymentBundle,
  executeV1PreparedBundle,
  type V1StageProgressEvent,
} from "@/lib/solana/transactions";
import type {
  CustomHopSpec,
  HopLibraryWallet,
  MultiHopperEnv,
  RouteTemplate,
  TokenPreset,
  V1EstimateResponse,
  V1PrepareResponse,
  V1Transfer,
  V1UsageResponse,
  V2RevolverConfig,
  V2Transfer,
} from "@/lib/multihopper/types";
import { RouteTopologySvg } from "./RouteTopologySvg";
import { FeeComparisonPanel } from "./FeeComparisonPanel";
import {
  BatchRecipientsEditor,
  type RecipientEntry,
} from "./BatchRecipientsEditor";
import { CustomRouteDesigner } from "./CustomRouteDesigner";
import { TransferExecutionModal } from "./TransferExecutionModal";
import { RevenueDashboard } from "./RevenueDashboard";
import { WebhookLab } from "./WebhookLab";

type ActiveTab = "compose" | "transfers" | "revenue" | "webhooks";
type EngineMode = "v2" | "v1-easy" | "v1-custom";

interface HopDeskAppProps {
  env: MultiHopperEnv;
  onEnvChange: (env: MultiHopperEnv) => void;
}

const DEFAULT_MAINNET_CUSTOM_HOPS: CustomHopSpec[] = [
  { bundle: "cex", waitSeconds: 120 },
  { bundle: "dex", waitSeconds: 240 },
  { bundle: "kol", waitSeconds: 360 },
];

const DEFAULT_DEVNET_CUSTOM_HOPS: CustomHopSpec[] = [
  { wallet: "64CuV85HHCydAwxQMoXwZ9HXoyw5qE65NkiJxCtuFErF", waitSeconds: 60 },
  { wallet: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", waitSeconds: 120 },
  { wallet: "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", waitSeconds: 180 },
];

function resolveTransferTokenMeta(
  v2: V2Transfer | null,
  v1: V1Transfer | null,
  fallback: TokenPreset
): { symbol: string; decimals: number } {
  const mint = v2 ? v2.tokenMint : v1 ? v1.tokenMint : undefined;
  if (mint === undefined) {
    return { symbol: fallback.symbol, decimals: fallback.decimals };
  }
  if (mint === null || mint === SOLANA_NATIVE_MINT) {
    return { symbol: "SOL", decimals: 9 };
  }
  const preset = TOKEN_PRESETS.find((t) => t.mint === mint);
  if (preset) {
    return { symbol: preset.symbol, decimals: preset.decimals };
  }
  return {
    symbol: `${mint.slice(0, 4)}…${mint.slice(-4)} (raw)`,
    decimals: 0,
  };
}

export function HopDeskApp({ env, onEnvChange }: HopDeskAppProps) {
  const { connection } = useConnection();
  const {
    wallets,
    wallet,
    publicKey,
    connected,
    connecting,
    connect,
    disconnect,
    signTransaction,
  } = useWallet();

  // Top-level navigation & connection modals
  const [activeTab, setActiveTab] = React.useState<ActiveTab>("compose");
  const [walletModalOpen, setWalletModalOpen] = React.useState(false);
  const [walletConnectError, setWalletConnectError] = React.useState<
    string | null
  >(null);
  const [apiModalOpen, setApiModalOpen] = React.useState(false);
  const userToggledEnvRef = React.useRef(false);

  // Per-environment Session API Keys (memory-only, strictly isolated between devnet and mainnet)
  const [sessionApiKeys, setSessionApiKeys] = React.useState<
    Record<MultiHopperEnv, string>
  >({ devnet: "", mainnet: "" });
  const activeSessionKey = sessionApiKeys[env];

  const [serverKeys, setServerKeys] = React.useState({
    devnet: false,
    mainnet: false,
  });
  const [rewardsWallet, setRewardsWallet] = React.useState(
    process.env.NEXT_PUBLIC_INTEGRATOR_REWARDS_WALLET ||
      "B8e3K3ShizxzYCzQxFuPdg35P19p5dQ6NLaiJw1hw5Ep"
  );

  // Route composer state
  const [engine, setEngine] = React.useState<EngineMode>("v2");
  const [selectedToken, setSelectedToken] = React.useState<TokenPreset>(
    TOKEN_PRESETS[0]!
  );
  const [singleAmountInput, setSingleAmountInput] = React.useState("2500");
  const [solPriceUsd, setSolPriceUsd] = React.useState(140);
  const [recipientMode, setRecipientMode] = React.useState<"single" | "multi">(
    "multi"
  );
  const [singleRecipient, setSingleRecipient] = React.useState(
    "7pBqizvE8vQZ29F49NWSu9cho3s7M9SqJyNN1UoQyQ2u"
  );
  const [recipients, setRecipients] = React.useState<RecipientEntry[]>([
    {
      id: "r1",
      address: "7pBqizvE8vQZ29F49NWSu9cho3s7M9SqJyNN1UoQyQ2u",
      amountTokens: "2500",
      label: "Protocol Eng",
    },
    {
      id: "r2",
      address: "3UdgSTpcUbiBSmgdPBiVHRMbcDS731kMT6bAQQZgE3c4",
      amountTokens: "1800",
      label: "Security Audit",
    },
    {
      id: "r3",
      address: "DQTf1yf1YM4B48PqJyQ53SEWGDM6ib4YBV7P3wm2MCxj",
      amountTokens: "1200",
      label: "Design Lead",
    },
  ]);

  const [hopsCount, setHopsCount] = React.useState(4);
  const [arrivalMinutes, setArrivalMinutes] = React.useState(15);
  const [revolverEnabled, setRevolverEnabled] = React.useState(false);
  const [revolverConfig, setRevolverConfig] = React.useState<V2RevolverConfig>({
    fragments: 4,
    minGapSeconds: 45,
    maxGapSeconds: 180,
  });
  const [customHops, setCustomHops] = React.useState<CustomHopSpec[]>(
    DEFAULT_DEVNET_CUSTOM_HOPS
  );
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<
    number | null
  >(null);
  const [templateError, setTemplateError] = React.useState<string | null>(null);
  const [manualRefundAddress, setManualRefundAddress] = React.useState("");

  // Live API responses
  const [v1Estimate, setV1Estimate] = React.useState<V1EstimateResponse | null>(
    null
  );
  const [v1EstimateMode, setV1EstimateMode] = React.useState<
    "live" | "simulation"
  >("simulation");
  const [v1Estimating, setV1Estimating] = React.useState(false);
  const [libraryWallets, setLibraryWallets] = React.useState<
    HopLibraryWallet[]
  >([]);
  const [libraryNotice, setLibraryNotice] = React.useState<string | null>(null);
  const [templates, setTemplates] = React.useState<RouteTemplate[]>([]);
  const [v1Transfers, setV1Transfers] = React.useState<V1Transfer[]>([]);
  const [v2Transfers, setV2Transfers] = React.useState<V2Transfer[]>([]);
  const [usage, setUsage] = React.useState<V1UsageResponse | null>(null);
  const [usageMode, setUsageMode] = React.useState<"live" | "simulation">(
    "simulation"
  );

  // Execution modal state
  const [execModalOpen, setExecModalOpen] = React.useState(false);
  const [activeV2Transfer, setActiveV2Transfer] =
    React.useState<V2Transfer | null>(null);
  const [activeV1Transfer, setActiveV1Transfer] =
    React.useState<V1Transfer | null>(null);
  const [v1Stages, setV1Stages] = React.useState<V1StageProgressEvent[]>([]);
  const [executing, setExecuting] = React.useState(false);
  const [lastTxSig, setLastTxSig] = React.useState<string | null>(null);
  const [execError, setExecError] = React.useState<string | null>(null);
  const [composerError, setComposerError] = React.useState<string | null>(null);
  const [creatingTransfer, setCreatingTransfer] = React.useState(false);

  const liveKeyConnected = Boolean(
    activeSessionKey.trim() ||
      (env === "mainnet" ? serverKeys.mainnet : serverKeys.devnet)
  );

  const handleSelectEnv = React.useCallback(
    (nextEnv: MultiHopperEnv) => {
      userToggledEnvRef.current = true;
      setSelectedTemplateId(null);
      setTemplateError(null);
      // Swap default preview hops between bundle (mainnet) and explicit wallets (devnet)
      setCustomHops((prev) => {
        if (nextEnv === "devnet" && prev.every((h) => "bundle" in h)) {
          return DEFAULT_DEVNET_CUSTOM_HOPS;
        }
        if (
          nextEnv === "mainnet" &&
          prev === DEFAULT_DEVNET_CUSTOM_HOPS
        ) {
          return DEFAULT_MAINNET_CUSTOM_HOPS;
        }
        return prev;
      });
      onEnvChange(nextEnv);
    },
    [onEnvChange]
  );

  const handleSelectEngine = React.useCallback((nextEngine: EngineMode) => {
    setEngine(nextEngine);
    if (nextEngine === "v1-easy") {
      setHopsCount((prev) => Math.max(3, prev));
    }
  }, []);

  const buildApiHeaders = React.useCallback(
    (includeJson = true): Record<string, string> => {
      const headers: Record<string, string> = { "x-mh-env": env };
      if (includeJson) headers["Content-Type"] = "application/json";
      if (activeSessionKey.trim()) {
        headers["x-mh-session-key"] = activeSessionKey.trim();
      }
      return headers;
    },
    [env, activeSessionKey]
  );

  // Initial health check & sync server-configured defaultEnv
  React.useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        if (data?.serverKeysConfigured) {
          setServerKeys(data.serverKeysConfigured);
        }
        if (data?.rewardsWallet) {
          setRewardsWallet(data.rewardsWallet);
        }
        if (
          !userToggledEnvRef.current &&
          (data?.defaultEnv === "mainnet" || data?.defaultEnv === "devnet")
        ) {
          onEnvChange(data.defaultEnv);
          if (data.defaultEnv === "mainnet") {
            setCustomHops(DEFAULT_MAINNET_CUSTOM_HOPS);
          }
        }
      })
      .catch(() => {});
  }, [onEnvChange]);

  // Keep SOL spot price consistent across both SOL pricing and screening quotes
  const effectiveTokenPriceUsd = selectedToken.isNativeSol
    ? solPriceUsd
    : selectedToken.defaultPriceUsd;

  // Derive active batch totals & raw amount
  const maxDestinations = engine === "v2" ? 255 : 20;
  const activeFeeMode: "v1" | "v2" = engine === "v2" ? "v2" : "v1";

  const parsedBatch = React.useMemo(() => {
    const csvLines = recipients
      .filter((r) => r.address.trim() || r.amountTokens.trim())
      .map((r) => `${r.address.trim()},${r.amountTokens.trim()},${r.label.trim()}`)
      .join("\n");
    return parseBatchDestinationsCsv(csvLines, selectedToken.decimals, {
      maxDestinations,
      isNativeSol: selectedToken.isNativeSol,
      feeMode: activeFeeMode,
    });
  }, [recipients, selectedToken, maxDestinations, activeFeeMode]);

  const effectiveAmountRaw = React.useMemo(() => {
    if (recipientMode === "multi") {
      return parsedBatch.totalRaw;
    }
    try {
      return parseTokenAmountToRaw(
        singleAmountInput,
        selectedToken.decimals
      ).toString();
    } catch {
      return "0";
    }
  }, [recipientMode, parsedBatch.totalRaw, singleAmountInput, selectedToken]);

  const effectiveDestinationCount =
    recipientMode === "multi" ? Math.max(1, parsedBatch.rows.length) : 1;

  const effectiveArrivalSeconds = React.useMemo(() => {
    if (engine === "v1-custom") {
      return customHops.reduce((acc, h) => acc + h.waitSeconds, 0);
    }
    return Math.max(60, arrivalMinutes * 60);
  }, [engine, customHops, arrivalMinutes]);

  // Compute v2 estimate instantaneously (including Revolver fragment network fees)
  const v2Estimate = React.useMemo(() => {
    if (BigInt(effectiveAmountRaw || "0") <= 0n) return null;
    try {
      return simulateV2Estimate({
        amountDeliveredRaw: effectiveAmountRaw,
        tokenMint: selectedToken.isNativeSol ? null : selectedToken.mint,
        tokenDecimals: selectedToken.decimals,
        tokenPriceUsd: effectiveTokenPriceUsd,
        solPriceUsd,
        hopCount: Math.max(1, Math.min(10, hopsCount)),
        destinationCount: effectiveDestinationCount,
        revolverFragments:
          engine === "v2" && recipientMode === "single" && revolverEnabled
            ? revolverConfig.fragments
            : undefined,
        samePayerAndRefund: !manualRefundAddress.trim(),
        env,
      });
    } catch {
      return null;
    }
  }, [
    effectiveAmountRaw,
    selectedToken,
    effectiveTokenPriceUsd,
    solPriceUsd,
    hopsCount,
    effectiveDestinationCount,
    engine,
    recipientMode,
    revolverEnabled,
    revolverConfig.fragments,
    manualRefundAddress,
    env,
  ]);

  // Debounced v1 /estimate call with AbortController to prevent stale race overrides
  React.useEffect(() => {
    if (BigInt(effectiveAmountRaw || "0") <= 0n) {
      setV1Estimate(null);
      return;
    }

    if (engine === "v1-custom" && selectedTemplateId === null) {
      const check = validateCustomRoute({
        hops: customHops,
        mode: recipientMode,
        env,
      });
      if (!check.valid) {
        setV1Estimate(null);
        return;
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setV1Estimating(true);
      try {
        const body: Record<string, unknown> = {
          env,
          tokenMint: selectedToken.mint,
          amountRaw: effectiveAmountRaw,
          tokenDecimals: selectedToken.decimals,
          tokenPriceUsd: effectiveTokenPriceUsd,
        };
        if (recipientMode === "multi") {
          body.destinationCount = Math.min(20, effectiveDestinationCount);
        }
        if (engine === "v1-custom") {
          if (selectedTemplateId !== null && liveKeyConnected) {
            body.routeTemplateId = selectedTemplateId;
          } else {
            body.route = { hops: customHops };
          }
        } else {
          body.hops = Math.max(3, Math.min(10, hopsCount));
          body.arrivalSeconds = Math.max(60, arrivalMinutes * 60);
        }

        const res = await fetch("/api/multihopper/estimate", {
          method: "POST",
          headers: buildApiHeaders(true),
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        const data = await res.json();
        if (!controller.signal.aborted && res.ok && data?.estimate) {
          setV1Estimate(data.estimate);
          setV1EstimateMode(data.mode === "live" ? "live" : "simulation");
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      } finally {
        if (!controller.signal.aborted) {
          setV1Estimating(false);
        }
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    env,
    engine,
    selectedToken,
    effectiveTokenPriceUsd,
    effectiveAmountRaw,
    recipientMode,
    effectiveDestinationCount,
    hopsCount,
    arrivalMinutes,
    customHops,
    selectedTemplateId,
    liveKeyConnected,
    buildApiHeaders,
  ]);

  // Fetch Hop Library, Templates, Transfers & Usage when env / key changes
  const refreshIntegrationData = React.useCallback(async () => {
    const headers = buildApiHeaders(false);
    try {
      const [libRes, tplRes, usageRes, v1Res, v2Res] = await Promise.all([
        fetch(`/api/multihopper/hop-library?env=${env}`, { headers }),
        fetch(`/api/multihopper/route-templates?env=${env}`, { headers }),
        fetch(`/api/multihopper/usage?env=${env}`, { headers }),
        fetch(`/api/multihopper/transfers?env=${env}&limit=20`, { headers }),
        fetch(`/api/multihopper/v2/transfers?env=${env}&limit=20`, { headers }),
      ]);

      if (libRes.ok) {
        const lib = await libRes.json();
        setLibraryWallets(lib.wallets ?? []);
        setLibraryNotice(lib.notice ?? null);
      }
      if (tplRes.ok) {
        const tpl = await tplRes.json();
        setTemplates(tpl.items ?? []);
      }
      if (usageRes.ok) {
        const u = await usageRes.json();
        setUsage(u.usage ?? null);
        setUsageMode(u.mode === "live" ? "live" : "simulation");
      }
      if (v1Res.ok) {
        const t1 = await v1Res.json();
        setV1Transfers(t1.items ?? []);
      }
      if (v2Res.ok) {
        const t2 = await v2Res.json();
        setV2Transfers(t2.transfers ?? []);
      }
    } catch {
      // non-fatal background refresh
    }
  }, [env, buildApiHeaders]);

  React.useEffect(() => {
    void refreshIntegrationData();
  }, [refreshIntegrationData]);

  // Create & Launch Transfer (v2 or v1)
  async function handleLaunchTransfer() {
    setComposerError(null);
    setExecError(null);
    setLastTxSig(null);

    if (!liveKeyConnected) {
      setApiModalOpen(true);
      setComposerError(
        `Connect a free MultiHopper ${env.toUpperCase()} API key to create live on-chain transfers.`
      );
      return;
    }

    if (BigInt(effectiveAmountRaw || "0") <= 0n) {
      setComposerError("Transfer amount must be greater than 0.");
      return;
    }

    if (recipientMode === "single") {
      const check = validateSolanaAddress(singleRecipient);
      if (!check.valid) {
        setComposerError(`Invalid recipient wallet: ${check.error}`);
        return;
      }
      if (!check.onCurve) {
        setComposerError(
          "Recipient wallet must be a regular on-curve Solana wallet (not a PDA or program address)."
        );
        return;
      }
    } else if (parsedBatch.errors.length > 0 || parsedBatch.rows.length === 0) {
      setComposerError(
        parsedBatch.errors[0] || "Add at least one valid destination row."
      );
      return;
    }

    setCreatingTransfer(true);
    try {
      if (engine === "v2") {
        const refundAddr =
          manualRefundAddress.trim() || publicKey?.toBase58() || "";
        const refundCheck = validateSolanaAddress(refundAddr);
        if (!refundCheck.valid) {
          throw new Error(
            "Connect your Solana wallet or enter a valid Refund Address for v2 One-Payment."
          );
        }

        if (revolverEnabled && recipientMode === "single") {
          const revErrs = validateRevolverConfig(revolverConfig);
          if (revErrs.length > 0) {
            throw new Error(revErrs.join(" "));
          }
        }

        const arrivalIso = new Date(
          Date.now() + Math.max(60, arrivalMinutes * 60) * 1000
        ).toISOString();

        const payload: Record<string, unknown> = {
          env,
          refundAddress: refundAddr,
          amount: effectiveAmountRaw,
          hopCount: Math.max(1, Math.min(10, hopsCount)),
          arrivalTime: arrivalIso,
          referenceId: generateExternalId("hdv2"),
          ...(publicKey ? { payer: publicKey.toBase58() } : {}),
          ...(!selectedToken.isNativeSol
            ? { tokenMint: selectedToken.mint }
            : {}),
        };

        if (recipientMode === "single") {
          payload.destination = singleRecipient.trim();
          if (revolverEnabled) {
            payload.revolver = revolverConfig;
          }
        } else {
          payload.destinations = parsedBatch.rows.map((r) => ({
            address: r.address,
            amount: r.amountRaw,
          }));
        }

        const res = await fetch("/api/multihopper/v2/transfers", {
          method: "POST",
          headers: buildApiHeaders(true),
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            `${data?.error?.code || "ERROR"}: ${data?.error?.message || "Create failed"}`
          );
        }

        setActiveV1Transfer(null);
        setActiveV2Transfer(data.transfer);
        setExecModalOpen(true);
        void refreshIntegrationData();
      } else {
        // v1 Create Transfer (Easy or Custom Route)
        if (!publicKey) {
          throw new Error(
            "Connect your Solana wallet (`sourceOwner`) to create & sign v1 Programmable Routes."
          );
        }

        if (engine === "v1-custom") {
          const customCheck = validateCustomRoute({
            hops: customHops,
            mode: recipientMode,
            env,
            sourceOwner: publicKey.toBase58(),
            recipientWallet:
              recipientMode === "single" ? singleRecipient.trim() : undefined,
            destinationWallets:
              recipientMode === "multi"
                ? parsedBatch.rows.map((r) => r.address)
                : [],
          });
          if (!customCheck.valid) {
            throw new Error(customCheck.errors.join(" "));
          }
        }

        const amountTokensDisplay = formatRawTokenAmount(
          effectiveAmountRaw,
          selectedToken.decimals,
          selectedToken.decimals
        ).replace(/,/g, "");

        const payload: Record<string, unknown> = {
          env,
          tokenMint: selectedToken.mint,
          amountRaw: effectiveAmountRaw,
          amountTokens: amountTokensDisplay,
          tokenDecimals: selectedToken.decimals,
          tokenSymbol: selectedToken.symbol,
          sourceOwner: publicKey.toBase58(),
          externalId: generateExternalId("hdv1"),
          tokenPriceUsd: effectiveTokenPriceUsd,
        };

        if (recipientMode === "single") {
          payload.recipientWallet = singleRecipient.trim();
        } else {
          payload.destinations = parsedBatch.rows.map((r) => ({
            wallet: r.address,
            amountRaw: r.amountRaw,
          }));
        }

        if (engine === "v1-custom") {
          if (selectedTemplateId !== null) {
            payload.routeTemplateId = selectedTemplateId;
          } else {
            payload.route = { hops: customHops };
          }
        } else {
          payload.hops = Math.max(3, Math.min(10, hopsCount));
          payload.arrivalSeconds = Math.max(60, arrivalMinutes * 60);
        }

        const res = await fetch("/api/multihopper/transfers", {
          method: "POST",
          headers: buildApiHeaders(true),
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            `${data?.error?.code || "ERROR"}: ${data?.error?.message || "Create transfer failed"}`
          );
        }

        setActiveV2Transfer(null);
        setActiveV1Transfer(data.transfer);
        setV1Stages([]);
        setExecModalOpen(true);
        void refreshIntegrationData();
      }
    } catch (err) {
      setComposerError(
        err instanceof Error ? err.message : "Transfer creation failed"
      );
    } finally {
      setCreatingTransfer(false);
    }
  }

  // Execute v2 One-Payment via connected Solana wallet (matching blockhash + strict err check)
  async function handlePayV2WithWallet() {
    if (!activeV2Transfer || !publicKey || !signTransaction) return;
    setExecuting(true);
    setExecError(null);
    try {
      const modalToken = resolveTransferTokenMeta(
        activeV2Transfer,
        null,
        selectedToken
      );
      const bundle = await buildV2OnePaymentBundle({
        transfer: activeV2Transfer,
        payer: publicKey,
        connection,
        tokenDecimals:
          activeV2Transfer.tokenMint && modalToken.decimals > 0
            ? modalToken.decimals
            : undefined,
      });
      const signed = await signTransaction(bundle.transaction);
      const sig = await connection.sendRawTransaction(
        signed.serialize({ requireAllSignatures: false }),
        {
          skipPreflight: false,
          maxRetries: 3,
        }
      );

      const confirmation =
        bundle.blockhash && bundle.lastValidBlockHeight !== undefined
          ? await connection.confirmTransaction(
              {
                signature: sig,
                blockhash: bundle.blockhash,
                lastValidBlockHeight: bundle.lastValidBlockHeight,
              },
              "confirmed"
            )
          : await connection.confirmTransaction(sig, "confirmed");

      if (confirmation.value.err) {
        throw new Error(
          `On-chain payment failed (${sig}): ${JSON.stringify(
            confirmation.value.err
          )}`
        );
      }

      setLastTxSig(sig);
      await handleRefreshActiveTransfer();
    } catch (err) {
      setExecError(
        err instanceof Error ? err.message : "Wallet payment failed"
      );
    } finally {
      setExecuting(false);
    }
  }

  // Execute / Resume v1 Ordered Transaction Bundle (with official 3s RPC propagation delay)
  async function handleResumeV1Prepare() {
    if (!activeV1Transfer || !signTransaction) return;
    setExecuting(true);
    setExecError(null);
    try {
      const prepRes = await fetch(
        `/api/multihopper/transfers/${activeV1Transfer.id}/prepare?env=${env}`,
        {
          method: "POST",
          headers: buildApiHeaders(false),
        }
      );
      const prepData = (await prepRes.json()) as V1PrepareResponse & {
        error?: { code: string; message: string };
      };
      if (!prepRes.ok) {
        throw new Error(
          `${prepData?.error?.code || "ERROR"}: ${
            prepData?.error?.message || "Prepare failed"
          }`
        );
      }

      const result = await executeV1PreparedBundle({
        preparedTxs: prepData.preparedTxs,
        connection,
        signTransaction,
        propagationDelayMs: 3000,
        confirmBroadcast: async (confirmBody) => {
          const cRes = await fetch(
            `/api/multihopper/transfers/${activeV1Transfer.id}/confirm-broadcast?env=${env}`,
            {
              method: "POST",
              headers: buildApiHeaders(true),
              body: JSON.stringify(confirmBody),
            }
          );
          const cData = await cRes.json();
          if (!cRes.ok) {
            throw new Error(
              `${cData?.error?.code || "ERROR"}: ${
                cData?.error?.message || "Confirm broadcast failed"
              }`
            );
          }
          return cData;
        },
        onProgress: (ev) => {
          setV1Stages((prev) => [...prev, ev]);
          if (ev.signature) setLastTxSig(ev.signature);
        },
      });

      setActiveV1Transfer((prev) =>
        prev
          ? { ...prev, status: result.finalStatus as V1Transfer["status"] }
          : prev
      );
      await handleRefreshActiveTransfer();
    } catch (err) {
      setExecError(
        err instanceof Error ? err.message : "Bundle broadcast failed"
      );
    } finally {
      setExecuting(false);
    }
  }

  async function handleRefreshActiveTransfer() {
    const headers = buildApiHeaders(false);
    try {
      if (activeV2Transfer) {
        const res = await fetch(
          `/api/multihopper/v2/transfers/${activeV2Transfer.transferId}?env=${env}`,
          { headers }
        );
        const data = await res.json();
        if (res.ok && data.transfer) setActiveV2Transfer(data.transfer);
      } else if (activeV1Transfer) {
        const res = await fetch(
          `/api/multihopper/transfers/${activeV1Transfer.id}?env=${env}`,
          { headers }
        );
        const data = await res.json();
        if (res.ok && data.transfer) setActiveV1Transfer(data.transfer);
      }
      void refreshIntegrationData();
    } catch {
      // ignore poll errors
    }
  }

  async function handleSaveTemplate(name: string, description: string) {
    setTemplateError(null);
    const res = await fetch("/api/multihopper/route-templates", {
      method: "POST",
      headers: buildApiHeaders(true),
      body: JSON.stringify({
        env,
        name,
        description: description || null,
        route: { hops: customHops },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setTemplateError(
        `${data?.error?.code || "ERROR"}: ${data?.error?.message || "Template save failed"}`
      );
      return;
    }
    if (data?.template?.id) {
      setSelectedTemplateId(data.template.id);
    }
    void refreshIntegrationData();
  }

  async function handleDeleteTemplate(id: number) {
    setTemplateError(null);
    const res = await fetch(`/api/multihopper/route-templates/${id}?env=${env}`, {
      method: "DELETE",
      headers: buildApiHeaders(false),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setTemplateError(
        `${data?.error?.code || "ERROR"}: ${data?.error?.message || "Template delete failed"}`
      );
      return;
    }
    if (selectedTemplateId === id) {
      setSelectedTemplateId(null);
    }
    void refreshIntegrationData();
  }

  const amountDisplayFormatted = formatRawTokenAmount(
    effectiveAmountRaw || "0",
    selectedToken.decimals,
    4
  );

  const modalTokenMeta = resolveTransferTokenMeta(
    activeV2Transfer,
    activeV1Transfer,
    selectedToken
  );

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-obsidian bg-precision-grid text-slate-100 flex flex-col">
      {/* Top Navigation Shell */}
      <header className="sticky top-0 z-30 border-b border-borderSubtle bg-obsidian/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Pure-Code 2D Brand Mark */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10">
              <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
                <path
                  d="M5 22 L12 10 L20 20 L27 9"
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="5" cy="22" r="2.6" fill="#34d399" />
                <circle cx="12" cy="10" r="2.6" fill="#06b6d4" />
                <circle cx="20" cy="20" r="2.6" fill="#38bdf8" />
                <circle cx="27" cy="9" r="2.8" fill="#a78bfa" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white">
                  HopDesk
                </span>
                <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  MULTIHOPPER v1 + v2
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Compliant Multi-Hop Treasury, Private Payroll &amp; Custom Route Console
              </p>
            </div>
          </div>

          {/* Right Controls: Cluster Switch + API Key + Solana Wallet */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Environment Toggle */}
            <div className="inline-flex rounded-lg border border-borderSubtle bg-surface p-0.5 text-xs font-mono">
              <button
                type="button"
                onClick={() => handleSelectEnv("devnet")}
                className={`rounded-md px-2.5 py-1 transition ${
                  env === "devnet"
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                DEVNET
              </button>
              <button
                type="button"
                onClick={() => handleSelectEnv("mainnet")}
                className={`rounded-md px-2.5 py-1 transition ${
                  env === "mainnet"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                MAINNET
              </button>
            </div>

            {/* API Key Drawer Button */}
            <button
              type="button"
              onClick={() => setApiModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                liveKeyConnected
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {liveKeyConnected ? "API Live" : "Connect API Key"}
            </button>

            {/* Solana Wallet Button */}
            {connected && publicKey ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-mono text-cyan-200">
                <Wallet className="h-3.5 w-3.5 text-cyan-400" />
                <span>
                  {publicKey.toBase58().slice(0, 4)}…
                  {publicKey.toBase58().slice(-4)}
                </span>
                <button
                  type="button"
                  onClick={() => void disconnect()}
                  className="ml-1 text-slate-400 hover:text-rose-300"
                  title="Disconnect wallet"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setWalletConnectError(null);
                  setWalletModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Wallet className="h-3.5 w-3.5" />
                {connecting ? "Connecting…" : "Connect Solana Wallet"}
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4 sm:px-6 border-t border-borderSubtle/60">
          {[
            { id: "compose" as const, label: "Route Composer", icon: SlidersHorizontal },
            {
              id: "transfers" as const,
              label: `Live Transfers (${v1Transfers.length + v2Transfers.length})`,
              icon: Activity,
            },
            { id: "revenue" as const, label: "Revenue & Qualification", icon: BarChart3 },
            { id: "webhooks" as const, label: "Webhooks & HMAC", icon: Webhook },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition ${
                  active
                    ? "border-emerald-400 text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        {/* Simulation Mode Transparency Banner */}
        {!liveKeyConnected && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <div className="flex items-start sm:items-center gap-2 flex-1 min-w-0">
              <Shield className="h-4 w-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                <strong>Simulation Preview Active:</strong> Pricing uses MultiHopper&apos;s exact documented on-chain fee schedule. Connect a free{" "}
                <a
                  href={MULTIHOPPER_DASHBOARDS[env]}
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-amber-100"
                >
                  {env.toUpperCase()} API key
                </a>{" "}
                to execute live transfers, save route templates &amp; read live Raydium pool quotes.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setApiModalOpen(true)}
              className="shrink-0 self-start sm:self-center rounded-md bg-amber-500/20 border border-amber-400/40 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-500/30"
            >
              Enter Session Key
            </button>
          </div>
        )}

        {/* TAB 1: ROUTE COMPOSER */}
        {activeTab === "compose" && (
          <div className="space-y-5">
            {/* Engine Selector Bar */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {[
                {
                  id: "v2" as const,
                  title: "Solana v2 · One-Payment",
                  badge: "RECOMMENDED UX",
                  desc: "Single plain wallet/CEX payment. Up to 255 destinations + Revolver fragmented timing.",
                },
                {
                  id: "v1-easy" as const,
                  title: "Solana v1 · Easy Route",
                  badge: "PROGRAMMABLE",
                  desc: "Live /estimate quotes + keeper-orchestrated 3–10 hop routes with resumable bundles.",
                },
                {
                  id: "v1-custom" as const,
                  title: "Solana v1 · Custom Route",
                  badge: "HOP LIBRARY",
                  desc: "Pick every hop wallet or CEX/DEX/KOL bundle, custom waits & reusable route templates.",
                },
              ].map((item) => {
                const selected = engine === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectEngine(item.id)}
                    className={`rounded-xl border p-4 text-left transition ${
                      selected
                        ? "border-emerald-500/60 bg-panel shadow-[0_0_0_1px_rgba(16,185,129,0.2)]"
                        : "border-borderSubtle bg-surface/80 hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">
                        {item.title}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          selected
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-obsidian text-slate-400"
                        }`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                      {item.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Live 2D SVG Topology */}
            <RouteTopologySvg
              engine={engine}
              tokenSymbol={selectedToken.symbol}
              amountDisplay={amountDisplayFormatted}
              hopsCount={engine === "v1-custom" ? customHops.length : hopsCount}
              arrivalSeconds={effectiveArrivalSeconds}
              destinationCount={effectiveDestinationCount}
              customHops={engine === "v1-custom" ? customHops : undefined}
              revolver={
                engine === "v2" && recipientMode === "single" && revolverEnabled
                  ? revolverConfig
                  : null
              }
              trmEnabled={env === "mainnet"}
            />

            {/* Asset & Route Parameters */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-5 rounded-xl border border-borderSubtle bg-surface/85 p-4 space-y-4">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Asset, Timing &amp; Privacy Parameters
                  </h3>
                </div>

                {/* Token Preset Selector */}
                <div className="grid grid-cols-4 gap-2">
                  {TOKEN_PRESETS.map((t) => (
                    <button
                      key={t.mint}
                      type="button"
                      onClick={() => setSelectedToken(t)}
                      className={`rounded-lg border py-2 text-center font-mono text-xs font-semibold transition ${
                        selectedToken.mint === t.mint
                          ? "border-cyan-500 bg-cyan-500/15 text-cyan-200"
                          : "border-borderSubtle bg-obsidian text-slate-400 hover:text-white"
                      }`}
                    >
                      {t.symbol}
                    </button>
                  ))}
                </div>

                {recipientMode === "single" && (
                  <div className="space-y-1.5">
                    <label className="block text-xs text-slate-400">
                      Amount ({selectedToken.symbol})
                    </label>
                    <input
                      type="text"
                      value={singleAmountInput}
                      onChange={(e) => setSingleAmountInput(e.target.value)}
                      className="w-full rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                )}

                {engine !== "v1-custom" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="flex justify-between text-xs text-slate-400">
                        <span>Abstraction Hops</span>
                        <span className="font-mono text-white">{hopsCount}</span>
                      </label>
                      <input
                        type="range"
                        min={engine === "v2" ? 1 : 3}
                        max={10}
                        value={hopsCount}
                        onChange={(e) => setHopsCount(Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="flex justify-between text-xs text-slate-400">
                        <span>Arrival Window</span>
                        <span className="font-mono text-white">
                          {arrivalMinutes} min
                        </span>
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={43200}
                        value={arrivalMinutes}
                        onChange={(e) =>
                          setArrivalMinutes(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full rounded-lg border border-borderSubtle bg-obsidian px-2.5 py-1.5 font-mono text-xs text-white tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {/* Revolver Fragmented Timing (v2 single destination) */}
                {engine === "v2" && recipientMode === "single" && (
                  <div className="rounded-lg border border-borderSubtle bg-obsidian p-3 space-y-2.5">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-xs font-medium text-violet-300">
                        Revolver Fragmented Delivery (v2)
                      </span>
                      <input
                        type="checkbox"
                        checked={revolverEnabled}
                        onChange={(e) => setRevolverEnabled(e.target.checked)}
                        className="accent-violet-500"
                      />
                    </label>
                    {revolverEnabled && (
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400">
                            Fragments (2-32)
                          </span>
                          <input
                            type="number"
                            min={2}
                            max={32}
                            value={revolverConfig.fragments}
                            onChange={(e) =>
                              setRevolverConfig((prev) => ({
                                ...prev,
                                fragments: Number(e.target.value) || 2,
                              }))
                            }
                            className="mt-1 w-full rounded border border-borderSubtle bg-surface px-2 py-1 font-mono text-xs text-white"
                          />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400">
                            Min Gap (s)
                          </span>
                          <input
                            type="number"
                            min={10}
                            value={revolverConfig.minGapSeconds}
                            onChange={(e) =>
                              setRevolverConfig((prev) => ({
                                ...prev,
                                minGapSeconds: Number(e.target.value) || 10,
                              }))
                            }
                            className="mt-1 w-full rounded border border-borderSubtle bg-surface px-2 py-1 font-mono text-xs text-white"
                          />
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400">
                            Max Gap (s)
                          </span>
                          <input
                            type="number"
                            min={revolverConfig.minGapSeconds}
                            value={revolverConfig.maxGapSeconds}
                            onChange={(e) =>
                              setRevolverConfig((prev) => ({
                                ...prev,
                                maxGapSeconds: Number(e.target.value) || 60,
                              }))
                            }
                            className="mt-1 w-full rounded border border-borderSubtle bg-surface px-2 py-1 font-mono text-xs text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {engine === "v2" && (
                  <div className="space-y-1">
                    <label className="block text-[11px] text-slate-400">
                      Refund Address (defaults to connected wallet)
                    </label>
                    <input
                      type="text"
                      value={manualRefundAddress}
                      onChange={(e) => setManualRefundAddress(e.target.value)}
                      placeholder={
                        publicKey
                          ? publicKey.toBase58()
                          : "Required if paying without connected wallet"
                      }
                      className="w-full rounded-lg border border-borderSubtle bg-obsidian px-2.5 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-600"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                  <span>SOL Ref Price (tier &amp; screening quote):</span>
                  <div className="flex items-center gap-1">
                    <span>$</span>
                    <input
                      type="number"
                      min={1}
                      value={solPriceUsd}
                      onChange={(e) =>
                        setSolPriceUsd(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="w-16 rounded border border-borderSubtle bg-obsidian px-1.5 py-0.5 font-mono text-xs text-slate-200"
                    />
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7">
                <BatchRecipientsEditor
                  mode={recipientMode}
                  onModeChange={setRecipientMode}
                  singleRecipient={singleRecipient}
                  onSingleRecipientChange={setSingleRecipient}
                  recipients={recipients}
                  onRecipientsChange={setRecipients}
                  maxDestinations={maxDestinations}
                  tokenSymbol={selectedToken.symbol}
                  tokenDecimals={selectedToken.decimals}
                  isNativeSol={selectedToken.isNativeSol}
                  feeMode={activeFeeMode}
                />
              </div>
            </div>

            {/* Custom Route Designer (when v1-custom is selected) */}
            {engine === "v1-custom" && (
              <CustomRouteDesigner
                env={env}
                mode={recipientMode}
                sourceOwner={publicKey?.toBase58()}
                recipientWallet={
                  recipientMode === "single" ? singleRecipient : undefined
                }
                destinationWallets={
                  recipientMode === "multi"
                    ? parsedBatch.rows.map((r) => r.address)
                    : []
                }
                hops={customHops}
                onHopsChange={setCustomHops}
                selectedTemplateId={selectedTemplateId}
                onSelectTemplate={(tpl) => {
                  if (!tpl) {
                    setSelectedTemplateId(null);
                    return;
                  }
                  setSelectedTemplateId(tpl.id);
                  setCustomHops(tpl.route.hops);
                }}
                libraryWallets={libraryWallets}
                libraryNotice={libraryNotice}
                templates={templates}
                onSaveTemplate={handleSaveTemplate}
                onDeleteTemplate={handleDeleteTemplate}
                templateError={templateError}
                liveKeyConnected={liveKeyConnected}
              />
            )}

            {/* Side-by-Side v2 vs v1 Fee & Revenue Comparison */}
            <FeeComparisonPanel
              env={env}
              engine={engine}
              tokenSymbol={selectedToken.symbol}
              tokenDecimals={selectedToken.decimals}
              v1Estimate={v1Estimate}
              v1Mode={v1EstimateMode}
              v1Loading={v1Estimating}
              v2Estimate={v2Estimate}
            />

            {/* Launch CTA */}
            {composerError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{composerError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/35 bg-panel/90 p-4">
              <div className="text-xs text-slate-300 space-y-0.5">
                <div className="font-semibold text-white">
                  Ready to Route {amountDisplayFormatted} {selectedToken.symbol}{" "}
                  {recipientMode === "multi"
                    ? `across ${effectiveDestinationCount} destinations`
                    : "to 1 recipient"}
                </div>
                <div className="text-slate-400">
                  Engine:{" "}
                  <span className="font-mono text-cyan-300">{engine}</span> ·
                  Cluster:{" "}
                  <span className="font-mono text-emerald-300">
                    {env.toUpperCase()}
                  </span>{" "}
                  · Non-custodial smart-contract vault with automatic TRM screening
                </div>
              </div>
              <button
                type="button"
                disabled={creatingTransfer}
                onClick={handleLaunchTransfer}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-950/50 hover:bg-emerald-500 disabled:opacity-50"
              >
                {creatingTransfer ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="h-4 w-4" />
                )}
                {engine === "v2"
                  ? "Create v2 One-Payment Route"
                  : "Create v1 Quote & Prepare Bundle"}
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: LIVE TRANSFERS */}
        {activeTab === "transfers" && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Live MultiHopper Transfers ({env.toUpperCase()})
                </h2>
                <p className="text-xs text-slate-400">
                  Real-time records fetched from GET /api/v2/solana/transfers and GET /api/v1/transfers
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshIntegrationData()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh All
              </button>
            </div>

            {v2Transfers.length === 0 && v1Transfers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-borderSubtle bg-surface/60 py-14 text-center space-y-2">
                <Activity className="mx-auto h-6 w-6 text-slate-500" />
                <div className="text-sm font-medium text-slate-300">
                  No transfers found for this {env} API key yet
                </div>
                <p className="text-xs text-slate-500">
                  Create a v1 or v2 route in the Route Composer tab to inspect live on-chain hops and export TRM compliance receipts.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-borderSubtle bg-surface/90 p-4 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Solana v2 One-Payment ({v2Transfers.length})
                  </h3>
                  <div className="space-y-2">
                    {v2Transfers.map((t) => {
                      const meta = resolveTransferTokenMeta(t, null, selectedToken);
                      return (
                        <button
                          key={t.transferId}
                          type="button"
                          onClick={() => {
                            setActiveV1Transfer(null);
                            setActiveV2Transfer(t);
                            setExecError(null);
                            setExecModalOpen(true);
                          }}
                          className="w-full rounded-lg border border-borderSubtle bg-obsidian p-3 text-left hover:border-cyan-500/50 transition"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono text-slate-200">
                              {t.transferId.slice(0, 14)}…
                            </span>
                            <span className="rounded bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                              {t.status}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-slate-400">
                            <span>
                              {formatRawTokenAmount(t.amount, meta.decimals)}{" "}
                              {meta.symbol}
                            </span>
                            <span>{new Date(t.createdAt).toLocaleString()}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-borderSubtle bg-surface/90 p-4 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    Solana v1 Programmable ({v1Transfers.length})
                  </h3>
                  <div className="space-y-2">
                    {v1Transfers.map((t) => {
                      const meta = resolveTransferTokenMeta(null, t, selectedToken);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setActiveV2Transfer(null);
                            setActiveV1Transfer(t);
                            setV1Stages([]);
                            setExecError(null);
                            setExecModalOpen(true);
                          }}
                          className="w-full rounded-lg border border-borderSubtle bg-obsidian p-3 text-left hover:border-emerald-500/50 transition"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono text-slate-200">
                              #{t.id} {t.externalId ? `· ${t.externalId}` : ""}
                            </span>
                            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
                              {t.status}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-slate-400">
                            <span>
                              Phase: {t.phase ?? "—"} · Hops:{" "}
                              {t.progress?.hopsCompleted ?? 0}/
                              {t.progress?.hopsTotal ?? t.hops ?? "?"}
                            </span>
                            <span>
                              {t.amountTokens
                                ? `${t.amountTokens} ${meta.symbol}`
                                : meta.symbol}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: REVENUE & QUALIFICATION */}
        {activeTab === "revenue" && (
          <RevenueDashboard
            env={env}
            usage={usage}
            usageMode={usageMode}
            rewardsWallet={rewardsWallet}
            onRewardsWalletChange={setRewardsWallet}
            onRefreshUsage={refreshIntegrationData}
          />
        )}

        {/* TAB 4: WEBHOOKS */}
        {activeTab === "webhooks" && (
          <WebhookLab
            env={env}
            liveKeyConnected={liveKeyConnected}
            buildApiHeaders={buildApiHeaders}
          />
        )}
      </main>

      {/* Protocol Transparency Footer */}
      <footer className="mt-8 border-t border-borderSubtle/70 bg-surface/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-[11px] text-slate-500 sm:px-6">
          <span>
            HopDesk · Powered by MultiHopper v1 &amp; v2 Solana APIs · Non-custodial 1:1 Token-2022 Vaults with on-chain TRM Labs compliance gate.
          </span>
          <span>
            Routing reduces simple linkage; it does not erase public-chain history or guarantee anonymity. Funds are never pooled or commingled.
          </span>
        </div>
      </footer>

      {/* Execution Modal */}
      <TransferExecutionModal
        open={execModalOpen}
        onClose={() => setExecModalOpen(false)}
        env={env}
        tokenSymbol={modalTokenMeta.symbol}
        tokenDecimals={modalTokenMeta.decimals}
        activeV2Transfer={activeV2Transfer}
        activeV1Transfer={activeV1Transfer}
        v1Stages={v1Stages}
        walletConnected={connected}
        onPayV2WithWallet={handlePayV2WithWallet}
        onResumeV1Prepare={handleResumeV1Prepare}
        onRefreshStatus={handleRefreshActiveTransfer}
        executing={executing}
        lastTxSignature={lastTxSig}
        executionError={execError}
      />

      {/* API Connection Modal */}
      {apiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-borderSubtle bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">
                  MultiHopper API Connection ({env.toUpperCase()})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setApiModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Enter a temporary {env.toUpperCase()} session key (isolated per cluster, kept strictly in browser memory, proxied only to{" "}
              <code>{env === "mainnet" ? "multihopper.com" : "devnet.multihopper.com"}</code>) or configure{" "}
              <code>MULTIHOPPER_{env.toUpperCase()}_API_KEY</code> on the server.
            </p>
            <div className="space-y-2">
              <label className="block text-xs text-slate-300">
                {env.toUpperCase()} Session API Key (
                {env === "devnet" ? "mh_test_..." : "mh_live_..."})
              </label>
              <input
                type="password"
                value={activeSessionKey}
                onChange={(e) =>
                  setSessionApiKeys((prev) => ({
                    ...prev,
                    [env]: e.target.value,
                  }))
                }
                placeholder={
                  env === "devnet" ? "mh_test_..." : "mh_live_..."
                }
                className="w-full rounded-lg border border-borderSubtle bg-obsidian px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <a
                href={MULTIHOPPER_DASHBOARDS[env]}
                target="_blank"
                rel="noreferrer"
                className="text-cyan-400 hover:underline"
              >
                Open {env} Developer Dashboard →
              </a>
              <div className="flex gap-2">
                {activeSessionKey && (
                  <button
                    type="button"
                    onClick={() =>
                      setSessionApiKeys((prev) => ({ ...prev, [env]: "" }))
                    }
                    className="rounded-lg border border-borderSubtle px-3 py-1.5 text-slate-300 hover:text-white"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setApiModalOpen(false);
                    void refreshIntegrationData();
                  }}
                  className="rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500"
                >
                  Apply &amp; Sync
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Solana Wallet Picker Modal */}
      {walletModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-borderSubtle bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Connect Solana Wallet ({env.toUpperCase()})
              </h3>
              <button
                type="button"
                onClick={() => setWalletModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {walletConnectError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{walletConnectError}</span>
              </div>
            )}
            {wallets.length === 0 ? (
              <div className="rounded-lg border border-borderSubtle bg-obsidian p-4 text-xs text-slate-400 space-y-2">
                <p>
                  No Solana Wallet Standard browser extensions detected (Phantom, Solflare, Backpack).
                </p>
                <p className="text-slate-500">
                  Install Phantom or Solflare to sign v1 bundles or 1-click v2 payments, or use v2 One-Payment manual address funding from any custody platform.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {wallets.map((w) => (
                  <button
                    key={w.adapter.name}
                    type="button"
                    onClick={async () => {
                      setWalletConnectError(null);
                      try {
                        await connect(w.adapter.name);
                        setWalletModalOpen(false);
                      } catch (err) {
                        setWalletConnectError(
                          err instanceof Error
                            ? err.message
                            : `Failed to connect ${w.adapter.name}`
                        );
                      }
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-borderSubtle bg-obsidian px-4 py-3 text-left hover:border-emerald-500/50"
                  >
                    <span className="text-xs font-semibold text-white">
                      {w.adapter.name}
                    </span>
                    <span className="flex items-center gap-1 font-mono text-[11px] text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {w.readyState}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {wallet && !connected && (
              <button
                type="button"
                onClick={async () => {
                  setWalletConnectError(null);
                  try {
                    await connect(wallet.adapter.name);
                    setWalletModalOpen(false);
                  } catch (err) {
                    setWalletConnectError(
                      err instanceof Error
                        ? err.message
                        : `Failed to connect ${wallet.adapter.name}`
                    );
                  }
                }}
                className="w-full rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Continue Connecting {wallet.adapter.name}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
