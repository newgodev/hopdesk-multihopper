"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Connection,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import { getSolanaRpcEndpoint } from "@/lib/solana/rpc";
import type { MultiHopperEnv } from "@/lib/multihopper/types";

interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  publicKey?: { toBytes?: () => Uint8Array; toBase58?: () => string; toString(): string } | null;
  connect: () => Promise<{ publicKey: { toString(): string } } | void>;
  disconnect: () => Promise<void>;
  signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
}

export interface DetectedSolanaWallet {
  adapter: {
    name: string;
  };
  readyState: "Installed";
  provider: InjectedSolanaProvider;
}

interface ConnectionContextValue {
  connection: Connection;
}

interface WalletContextValue {
  wallets: DetectedSolanaWallet[];
  wallet: DetectedSolanaWallet | null;
  publicKey: PublicKey | null;
  connected: boolean;
  connecting: boolean;
  select: (name: string) => void;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  signTransaction?: <T extends Transaction | VersionedTransaction>(
    tx: T
  ) => Promise<T>;
}

const ConnectionContext = createContext<ConnectionContextValue | null>(null);
const WalletContext = createContext<WalletContextValue | null>(null);

function discoverBrowserWallets(): DetectedSolanaWallet[] {
  if (typeof window === "undefined") return [];
  const win = window as unknown as {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider } & InjectedSolanaProvider;
    solana?: InjectedSolanaProvider;
  };

  const found: DetectedSolanaWallet[] = [];
  const seenProviders = new Set<InjectedSolanaProvider>();

  const pushIfValid = (name: string, provider?: InjectedSolanaProvider) => {
    if (
      provider &&
      typeof provider.connect === "function" &&
      typeof provider.signTransaction === "function" &&
      !seenProviders.has(provider)
    ) {
      seenProviders.add(provider);
      found.push({
        adapter: { name },
        readyState: "Installed",
        provider,
      });
    }
  };

  pushIfValid("Phantom", win.phantom?.solana);
  pushIfValid("Solflare", win.solflare);
  pushIfValid("Backpack", win.backpack?.solana ?? win.backpack);
  if (win.solana) {
    const label = win.solana.isPhantom
      ? "Phantom"
      : win.solana.isSolflare
        ? "Solflare"
        : win.solana.isBackpack
          ? "Backpack"
          : "Solana Browser Wallet";
    pushIfValid(label, win.solana);
  }

  return found;
}

interface SolanaWalletProviderProps {
  env: MultiHopperEnv;
  children: React.ReactNode;
}

/**
 * Lightweight, zero-bloat Solana browser wallet provider supporting Phantom, Solflare, Backpack,
 * and standard injected Solana providers without pulling React Native mobile adapters into web builds.
 */
export function SolanaWalletProvider({
  env,
  children,
}: SolanaWalletProviderProps) {
  const endpoint = useMemo(() => getSolanaRpcEndpoint(env), [env]);
  const connection = useMemo(
    () => new Connection(endpoint, "confirmed"),
    [endpoint]
  );

  const [wallets, setWallets] = useState<DetectedSolanaWallet[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState<PublicKey | null>(null);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    setWallets(discoverBrowserWallets());
    const timer = setTimeout(() => {
      setWallets(discoverBrowserWallets());
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  const wallet = useMemo(
    () => wallets.find((w) => w.adapter.name === selectedName) ?? null,
    [wallets, selectedName]
  );

  const select = useCallback((name: string) => {
    setSelectedName(name);
  }, []);

  const connect = useCallback(async () => {
    const target =
      wallets.find((w) => w.adapter.name === selectedName) ?? wallets[0];
    if (!target) {
      throw new Error("No Solana browser wallet detected.");
    }
    setSelectedName(target.adapter.name);
    setConnecting(true);
    try {
      const resp = await target.provider.connect();
      const rawPk = resp?.publicKey ?? target.provider.publicKey;
      if (!rawPk) {
        throw new Error("Wallet connected without returning a public key.");
      }
      setPublicKey(new PublicKey(rawPk.toString()));
    } finally {
      setConnecting(false);
    }
  }, [wallets, selectedName]);

  const disconnect = useCallback(async () => {
    try {
      await wallet?.provider.disconnect();
    } finally {
      setPublicKey(null);
    }
  }, [wallet]);

  const signTransaction = useMemo(() => {
    if (!wallet || !publicKey) return undefined;
    return <T extends Transaction | VersionedTransaction>(tx: T): Promise<T> =>
      wallet.provider.signTransaction(tx);
  }, [wallet, publicKey]);

  const walletValue = useMemo<WalletContextValue>(
    () => ({
      wallets,
      wallet,
      publicKey,
      connected: Boolean(publicKey),
      connecting,
      select,
      connect,
      disconnect,
      signTransaction,
    }),
    [
      wallets,
      wallet,
      publicKey,
      connecting,
      select,
      connect,
      disconnect,
      signTransaction,
    ]
  );

  return (
    <ConnectionContext.Provider value={{ connection }}>
      <WalletContext.Provider value={walletValue}>
        {children}
      </WalletContext.Provider>
    </ConnectionContext.Provider>
  );
}

export function useConnection(): ConnectionContextValue {
  const ctx = useContext(ConnectionContext);
  if (!ctx) {
    throw new Error("useConnection must be used inside SolanaWalletProvider");
  }
  return ctx;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used inside SolanaWalletProvider");
  }
  return ctx;
}
