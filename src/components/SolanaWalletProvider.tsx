"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  publicKey?: {
    toBytes?: () => Uint8Array;
    toBase58?: () => string;
    toString(): string;
  } | null;
  connect: () => Promise<{ publicKey?: { toString(): string } } | void>;
  disconnect: () => Promise<void>;
  signTransaction: <T extends Transaction | VersionedTransaction>(
    tx: T
  ) => Promise<T>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  off?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (
    event: string,
    listener: (...args: unknown[]) => void
  ) => void;
}

interface WalletStandardAccount {
  address: string;
  publicKey?: Uint8Array;
}

interface WalletStandardWallet {
  name: string;
  chains?: readonly string[];
  accounts?: readonly WalletStandardAccount[];
  features?: Record<string, unknown>;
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
  connect: (walletName?: string) => Promise<void>;
  disconnect: () => Promise<void>;
  signTransaction?: <T extends Transaction | VersionedTransaction>(
    tx: T
  ) => Promise<T>;
}

const ConnectionContext = createContext<ConnectionContextValue | null>(null);
const WalletContext = createContext<WalletContextValue | null>(null);

function wrapWalletStandardProvider(
  stdWallet: WalletStandardWallet
): InjectedSolanaProvider | null {
  const features = stdWallet.features ?? {};
  const connectFeature = features["standard:connect"] as
    | { connect: () => Promise<{ accounts: readonly WalletStandardAccount[] }> }
    | undefined;
  const disconnectFeature = features["standard:disconnect"] as
    | { disconnect: () => Promise<void> }
    | undefined;
  const signTxFeature = features["solana:signTransaction"] as
    | {
        signTransaction: (
          ...inputs: Array<{
            transaction: Uint8Array;
            account: WalletStandardAccount;
          }>
        ) => Promise<Array<{ signedTransaction: Uint8Array }>>;
      }
    | undefined;

  if (
    !connectFeature ||
    typeof connectFeature.connect !== "function" ||
    !signTxFeature ||
    typeof signTxFeature.signTransaction !== "function"
  ) {
    return null;
  }

  let activeAccount: WalletStandardAccount | null =
    stdWallet.accounts?.[0] ?? null;

  return {
    get publicKey() {
      return activeAccount ? { toString: () => activeAccount!.address } : null;
    },
    async connect() {
      const res = await connectFeature.connect();
      activeAccount = res.accounts?.[0] ?? stdWallet.accounts?.[0] ?? null;
      if (!activeAccount) {
        throw new Error(`${stdWallet.name} did not return a Solana account.`);
      }
      return { publicKey: { toString: () => activeAccount!.address } };
    },
    async disconnect() {
      activeAccount = null;
      if (disconnectFeature && typeof disconnectFeature.disconnect === "function") {
        await disconnectFeature.disconnect();
      }
    },
    async signTransaction<T extends Transaction | VersionedTransaction>(
      tx: T
    ): Promise<T> {
      if (!activeAccount) {
        throw new Error(`${stdWallet.name} wallet is not connected.`);
      }
      const serialized =
        tx instanceof VersionedTransaction
          ? tx.serialize()
          : tx.serialize({ requireAllSignatures: false });
      const results = await signTxFeature.signTransaction({
        transaction: serialized,
        account: activeAccount,
      });
      const signedBytes = results[0]?.signedTransaction;
      if (!signedBytes) {
        throw new Error(`${stdWallet.name} returned an empty signed transaction.`);
      }
      if (tx instanceof VersionedTransaction) {
        return VersionedTransaction.deserialize(signedBytes) as T;
      }
      return Transaction.from(signedBytes) as T;
    },
  };
}

function discoverBrowserWallets(
  standardWallets: DetectedSolanaWallet[]
): DetectedSolanaWallet[] {
  if (typeof window === "undefined") return [];
  const win = window as unknown as {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider } & InjectedSolanaProvider;
    solana?: InjectedSolanaProvider;
  };

  const found: DetectedSolanaWallet[] = [];
  const seenProviders = new Set<InjectedSolanaProvider>();
  const seenNames = new Set<string>();

  const pushIfValid = (name: string, provider?: InjectedSolanaProvider) => {
    if (
      provider &&
      typeof provider.connect === "function" &&
      typeof provider.signTransaction === "function" &&
      !seenProviders.has(provider) &&
      !seenNames.has(name.toLowerCase())
    ) {
      seenProviders.add(provider);
      seenNames.add(name.toLowerCase());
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

  for (const sw of standardWallets) {
    pushIfValid(sw.adapter.name, sw.provider);
  }

  return found;
}

interface SolanaWalletProviderProps {
  env: MultiHopperEnv;
  children: React.ReactNode;
}

/**
 * Lightweight, zero-bloat Solana browser wallet provider supporting Phantom, Solflare, Backpack,
 * injected providers, and Wallet Standard registration without pulling React Native adapters into web builds.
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

  const standardWalletsRef = useRef<DetectedSolanaWallet[]>([]);
  const [wallets, setWallets] = useState<DetectedSolanaWallet[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState<PublicKey | null>(null);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setWallets(discoverBrowserWallets(standardWalletsRef.current));
    };

    const registerStandardWallet = (stdWallet: WalletStandardWallet) => {
      const isSolana =
        !stdWallet.chains ||
        stdWallet.chains.some((c) => c.startsWith("solana:"));
      if (!isSolana) return;
      const wrapped = wrapWalletStandardProvider(stdWallet);
      if (!wrapped) return;
      if (
        !standardWalletsRef.current.some(
          (w) => w.adapter.name.toLowerCase() === stdWallet.name.toLowerCase()
        )
      ) {
        standardWalletsRef.current = [
          ...standardWalletsRef.current,
          {
            adapter: { name: stdWallet.name },
            readyState: "Installed",
            provider: wrapped,
          },
        ];
        refresh();
      }
    };

    const handleRegisterEvent = (event: Event) => {
      const custom = event as CustomEvent<(api: { register: (...w: WalletStandardWallet[]) => () => void }) => void>;
      if (typeof custom.detail === "function") {
        custom.detail({
          register: (...registered: WalletStandardWallet[]) => {
            registered.forEach(registerStandardWallet);
            return () => {};
          },
        });
      }
    };

    window.addEventListener("wallet-standard:register-wallet", handleRegisterEvent);
    try {
      window.dispatchEvent(
        new CustomEvent("wallet-standard:app-ready", {
          detail: {
            register: (...registered: WalletStandardWallet[]) => {
              registered.forEach(registerStandardWallet);
              return () => {};
            },
          },
        })
      );
    } catch {
      // Ignore environments restricting CustomEvent dispatch
    }

    refresh();
    const timer = setTimeout(refresh, 600);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(
        "wallet-standard:register-wallet",
        handleRegisterEvent
      );
    };
  }, []);

  const wallet = useMemo(
    () => wallets.find((w) => w.adapter.name === selectedName) ?? null,
    [wallets, selectedName]
  );

  // Sync account switches and extension-initiated disconnects
  useEffect(() => {
    const provider = wallet?.provider;
    if (!provider || typeof provider.on !== "function") return;

    const handleAccountChanged = (nextPk: unknown) => {
      if (nextPk && typeof (nextPk as { toString(): string }).toString === "function") {
        try {
          setPublicKey(new PublicKey((nextPk as { toString(): string }).toString()));
          return;
        } catch {
          // Fall through to disconnect state
        }
      }
      setPublicKey(null);
    };

    const handleDisconnect = () => {
      setPublicKey(null);
    };

    provider.on("accountChanged", handleAccountChanged);
    provider.on("disconnect", handleDisconnect);
    return () => {
      const unsub = provider.off ?? provider.removeListener;
      if (typeof unsub === "function") {
        unsub.call(provider, "accountChanged", handleAccountChanged);
        unsub.call(provider, "disconnect", handleDisconnect);
      }
    };
  }, [wallet]);

  const select = useCallback((name: string) => {
    setSelectedName(name);
  }, []);

  const connect = useCallback(
    async (walletName?: string) => {
      const requestedName = walletName ?? selectedName;
      const target =
        (requestedName
          ? wallets.find((w) => w.adapter.name === requestedName)
          : undefined) ?? wallets[0];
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
    },
    [wallets, selectedName]
  );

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
