import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  createTransferCheckedInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  unpackMint,
} from "@solana/spl-token";
import type {
  V1ConfirmBroadcastRequest,
  V1PreparedTxs,
  V2Transfer,
} from "../multihopper/types";

export type WalletSignTransactionFn = <
  T extends Transaction | VersionedTransaction
>(
  tx: T
) => Promise<T>;

export type V1BundleStage =
  | "keeper_funding"
  | "confirm_keeper_funding"
  | "route_init"
  | "orchestrator_init"
  | "session_init"
  | "dispersion_init"
  | "confirm_final";

export interface V1StageProgressEvent {
  stage: V1BundleStage;
  status: "running" | "done" | "skipped" | "error";
  detail: string;
  signature?: string;
}

export interface V1BundleExecutionResult {
  keeperFundingSignature?: string;
  routeInitSignatures: string[];
  orchestratorInitSignature?: string;
  sessionInitSignatures: string[];
  dispersionInitSignatures: string[];
  finalStatus: string;
}

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Decodes a base64-encoded Solana transaction (either VersionedTransaction or legacy Transaction).
 * Matches MultiHopper /prepare docs: orchestratorInitTx is legacy Transaction; others are VersionedTransaction.
 */
export function deserializeSolanaTx(
  base64: string,
  expectedKind: "versioned" | "legacy"
): VersionedTransaction | Transaction {
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0) {
    throw new Error("Empty serialized transaction payload");
  }

  if (expectedKind === "legacy") {
    try {
      return Transaction.from(bytes);
    } catch {
      return VersionedTransaction.deserialize(bytes);
    }
  }

  try {
    return VersionedTransaction.deserialize(bytes);
  } catch {
    return Transaction.from(bytes);
  }
}

async function signBroadcastAndConfirm(params: {
  tx: VersionedTransaction | Transaction;
  connection: Connection;
  signTransaction: WalletSignTransactionFn;
  recentBlockhash: string;
  lastValidBlockHeight: number;
}): Promise<string> {
  const signed = await params.signTransaction(params.tx);
  const rawBytes =
    signed instanceof VersionedTransaction
      ? signed.serialize()
      : signed.serialize({ requireAllSignatures: false });
  const signature = await params.connection.sendRawTransaction(rawBytes, {
    skipPreflight: false,
    maxRetries: 3,
  });

  const confirmation = await params.connection.confirmTransaction(
    {
      signature,
      blockhash: params.recentBlockhash,
      lastValidBlockHeight: params.lastValidBlockHeight,
    },
    "confirmed"
  );

  if (confirmation.value.err) {
    throw new Error(
      `On-chain transaction failed (${signature}): ${JSON.stringify(
        confirmation.value.err
      )}`
    );
  }

  return signature;
}

/**
 * Executes a MultiHopper v1 /prepare bundle strictly in documented order:
 *   keeperFundingTx -> confirm(intermediate) -> routeInitTxs -> orchestratorInitTx -> sessionInitTxs -> dispersionInitTxs -> confirm(final)
 * Resumable: any null / empty groups already landed on chain are skipped automatically.
 * Supports official RPC state propagation delay between routeInitTxs and after route/orchestrator init.
 */
export async function executeV1PreparedBundle(params: {
  preparedTxs: V1PreparedTxs;
  connection: Connection;
  signTransaction: WalletSignTransactionFn;
  confirmBroadcast: (
    payload: V1ConfirmBroadcastRequest
  ) => Promise<{ transfer: { status: string } }>;
  onProgress?: (event: V1StageProgressEvent) => void;
  propagationDelayMs?: number;
}): Promise<V1BundleExecutionResult> {
  const {
    preparedTxs,
    connection,
    signTransaction,
    confirmBroadcast,
    onProgress,
    propagationDelayMs = 0,
  } = params;

  let keeperFundingSignature: string | undefined;
  const routeInitSignatures: string[] = [];
  let orchestratorInitSignature: string | undefined;
  const sessionInitSignatures: string[] = [];
  const dispersionInitSignatures: string[] = [];
  let activeStage: V1BundleStage = "keeper_funding";

  try {
    // 1. Keeper funding (MUST broadcast & confirm FIRST)
    if (preparedTxs.keeperFundingTx) {
      activeStage = "keeper_funding";
      onProgress?.({
        stage: "keeper_funding",
        status: "running",
        detail: "Signing and broadcasting keeper funding transaction...",
      });
      const tx = deserializeSolanaTx(preparedTxs.keeperFundingTx, "versioned");
      keeperFundingSignature = await signBroadcastAndConfirm({
        tx,
        connection,
        signTransaction,
        recentBlockhash: preparedTxs.recentBlockhash,
        lastValidBlockHeight: preparedTxs.lastValidBlockHeight,
      });
      onProgress?.({
        stage: "keeper_funding",
        status: "done",
        detail: "Keeper funding confirmed on-chain.",
        signature: keeperFundingSignature,
      });

      // Intermediate confirm-broadcast right after keeperFundingTx per official docs
      activeStage = "confirm_keeper_funding";
      onProgress?.({
        stage: "confirm_keeper_funding",
        status: "running",
        detail: "Recording keeper funding signature with MultiHopper...",
      });
      await confirmBroadcast({
        routeInitSignatures: [],
        keeperFundingSignature,
      });
      onProgress?.({
        stage: "confirm_keeper_funding",
        status: "done",
        detail: "Keeper funding recorded.",
      });
    } else {
      onProgress?.({
        stage: "keeper_funding",
        status: "skipped",
        detail: "Keeper already funded on-chain (resumed).",
      });
    }

    // 2. Route init transactions
    if (preparedTxs.routeInitTxs.length > 0) {
      activeStage = "route_init";
      for (let i = 0; i < preparedTxs.routeInitTxs.length; i++) {
        const entry = preparedTxs.routeInitTxs[i]!;
        const base64 = typeof entry === "string" ? entry : entry.base64;
        onProgress?.({
          stage: "route_init",
          status: "running",
          detail: `Broadcasting routeInitTx ${i + 1}/${preparedTxs.routeInitTxs.length}...`,
        });
        const tx = deserializeSolanaTx(base64, "versioned");
        const sig = await signBroadcastAndConfirm({
          tx,
          connection,
          signTransaction,
          recentBlockhash: preparedTxs.recentBlockhash,
          lastValidBlockHeight: preparedTxs.lastValidBlockHeight,
        });
        routeInitSignatures.push(sig);
        onProgress?.({
          stage: "route_init",
          status: "done",
          detail: `routeInitTx ${i + 1}/${preparedTxs.routeInitTxs.length} confirmed.`,
          signature: sig,
        });
        // Per official docs: wait for RPC account propagation between and after routeInitTxs
        await sleepMs(propagationDelayMs);
      }
    } else {
      onProgress?.({
        stage: "route_init",
        status: "skipped",
        detail: "Route already deployed on-chain.",
      });
    }

    // 3. Orchestrator init transaction (legacy Transaction)
    if (preparedTxs.orchestratorInitTx) {
      activeStage = "orchestrator_init";
      onProgress?.({
        stage: "orchestrator_init",
        status: "running",
        detail:
          "Broadcasting orchestratorInitTx (includes compliance screening fee on mainnet)...",
      });
      const tx = deserializeSolanaTx(preparedTxs.orchestratorInitTx, "legacy");
      orchestratorInitSignature = await signBroadcastAndConfirm({
        tx,
        connection,
        signTransaction,
        recentBlockhash: preparedTxs.recentBlockhash,
        lastValidBlockHeight: preparedTxs.lastValidBlockHeight,
      });
      onProgress?.({
        stage: "orchestrator_init",
        status: "done",
        detail: "Orchestrator initialized on-chain.",
        signature: orchestratorInitSignature,
      });
      await sleepMs(propagationDelayMs);
    } else {
      onProgress?.({
        stage: "orchestrator_init",
        status: "skipped",
        detail: "Orchestrator already initialized.",
      });
    }

    // 4. Session init transactions
    if (preparedTxs.sessionInitTxs.length > 0) {
      activeStage = "session_init";
      for (let i = 0; i < preparedTxs.sessionInitTxs.length; i++) {
        onProgress?.({
          stage: "session_init",
          status: "running",
          detail: `Broadcasting sessionInitTx ${i + 1}/${preparedTxs.sessionInitTxs.length}...`,
        });
        const tx = deserializeSolanaTx(preparedTxs.sessionInitTxs[i]!, "versioned");
        const sig = await signBroadcastAndConfirm({
          tx,
          connection,
          signTransaction,
          recentBlockhash: preparedTxs.recentBlockhash,
          lastValidBlockHeight: preparedTxs.lastValidBlockHeight,
        });
        sessionInitSignatures.push(sig);
        onProgress?.({
          stage: "session_init",
          status: "done",
          detail: `sessionInitTx ${i + 1}/${preparedTxs.sessionInitTxs.length} confirmed.`,
          signature: sig,
        });
      }
    } else {
      onProgress?.({
        stage: "session_init",
        status: "skipped",
        detail: "All step PDAs already initialized.",
      });
    }

    // 5. Multi-destination dispersion init transactions (after routeInitTxs)
    if (preparedTxs.dispersionInitTxs.length > 0) {
      activeStage = "dispersion_init";
      for (let i = 0; i < preparedTxs.dispersionInitTxs.length; i++) {
        onProgress?.({
          stage: "dispersion_init",
          status: "running",
          detail: `Broadcasting dispersionInitTx ${i + 1}/${preparedTxs.dispersionInitTxs.length}...`,
        });
        const tx = deserializeSolanaTx(
          preparedTxs.dispersionInitTxs[i]!,
          "versioned"
        );
        const sig = await signBroadcastAndConfirm({
          tx,
          connection,
          signTransaction,
          recentBlockhash: preparedTxs.recentBlockhash,
          lastValidBlockHeight: preparedTxs.lastValidBlockHeight,
        });
        dispersionInitSignatures.push(sig);
        onProgress?.({
          stage: "dispersion_init",
          status: "done",
          detail: `dispersionInitTx ${i + 1}/${preparedTxs.dispersionInitTxs.length} confirmed.`,
          signature: sig,
        });
      }
    }

    // 6. Final confirm-broadcast
    activeStage = "confirm_final";
    onProgress?.({
      stage: "confirm_final",
      status: "running",
      detail: "Finalizing broadcast confirmation with MultiHopper...",
    });

    const finalPayload: V1ConfirmBroadcastRequest = {
      routeInitSignatures,
      ...(keeperFundingSignature ? { keeperFundingSignature } : {}),
      ...(orchestratorInitSignature ? { orchestratorInitSignature } : {}),
      ...(sessionInitSignatures.length > 0 ? { sessionInitSignatures } : {}),
      ...(dispersionInitSignatures.length > 0
        ? { dispersionInitSignatures }
        : {}),
    };

    const finalRes = await confirmBroadcast(finalPayload);
    onProgress?.({
      stage: "confirm_final",
      status: "done",
      detail: `Transfer entered "${finalRes.transfer.status}" state. Keepers & TRM screening now active.`,
    });

    return {
      keeperFundingSignature,
      routeInitSignatures,
      orchestratorInitSignature,
      sessionInitSignatures,
      dispersionInitSignatures,
      finalStatus: finalRes.transfer.status,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Transaction stage failed";
    onProgress?.({
      stage: activeStage,
      status: "error",
      detail: `${msg} — Click Resume to re-call /prepare and skip already-landed transactions.`,
    });
    throw err;
  }
}

export interface V2BuiltPaymentBundle {
  transaction: Transaction;
  blockhash?: string;
  lastValidBlockHeight?: number;
}

/**
 * Builds a single atomic Solana Transaction (with matching blockhash metadata) to fund a MultiHopper v2 One-Payment transfer:
 * - Native SOL: single SystemProgram.transfer to payment.address
 * - SPL / Token-2022: single tx combining SPL transfer (checked when decimals known) to payment.tokenAccount + SOL fee transfer to payment.address
 */
export async function buildV2OnePaymentBundle(params: {
  transfer: V2Transfer;
  payer: PublicKey;
  connection?: Connection;
  tokenProgramOverride?: PublicKey;
  tokenDecimals?: number;
  recentBlockhash?: string;
  lastValidBlockHeight?: number;
}): Promise<V2BuiltPaymentBundle> {
  const { transfer, payer } = params;
  if (!transfer.payment) {
    throw new Error("Transfer has no active payment instructions.");
  }

  const paymentAddress = new PublicKey(transfer.payment.address);
  const tx = new Transaction();

  if (!transfer.tokenMint) {
    // Native SOL transfer
    const lamports = BigInt(transfer.payment.amount);
    if (lamports <= 0n) {
      throw new Error("Payment amount must be positive.");
    }
    tx.add(
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: paymentAddress,
        lamports,
      })
    );
  } else {
    // SPL or Token-2022 transfer + SOL operational/screening fee in one atomic transaction
    const mintPubkey = new PublicKey(transfer.tokenMint);
    let tokenProgramId = params.tokenProgramOverride ?? TOKEN_PROGRAM_ID;
    let resolvedDecimals = params.tokenDecimals;

    if (params.connection) {
      const mintInfo = await params.connection.getAccountInfo(mintPubkey);
      if (mintInfo) {
        if (
          !params.tokenProgramOverride &&
          mintInfo.owner.equals(TOKEN_2022_PROGRAM_ID)
        ) {
          tokenProgramId = TOKEN_2022_PROGRAM_ID;
        }
        if (resolvedDecimals === undefined) {
          try {
            const unpacked = unpackMint(mintPubkey, mintInfo, tokenProgramId);
            resolvedDecimals = unpacked.decimals;
          } catch {
            // Fall back to standard transfer instruction if mint data could not be unpacked
          }
        }
      }
    }

    const sourceAta = getAssociatedTokenAddressSync(
      mintPubkey,
      payer,
      false,
      tokenProgramId
    );
    const destTokenAccount = transfer.payment.tokenAccount
      ? new PublicKey(transfer.payment.tokenAccount)
      : getAssociatedTokenAddressSync(
          mintPubkey,
          paymentAddress,
          true,
          tokenProgramId
        );

    const tokenAmount = BigInt(transfer.payment.amount);
    if (tokenAmount <= 0n) {
      throw new Error("Token payment amount must be positive.");
    }

    if (resolvedDecimals !== undefined) {
      tx.add(
        createTransferCheckedInstruction(
          sourceAta,
          mintPubkey,
          destTokenAccount,
          payer,
          tokenAmount,
          resolvedDecimals,
          [],
          tokenProgramId
        )
      );
    } else {
      tx.add(
        createTransferInstruction(
          sourceAta,
          destTokenAccount,
          payer,
          tokenAmount,
          [],
          tokenProgramId
        )
      );
    }

    if (transfer.payment.solAmount) {
      const solLamports = BigInt(transfer.payment.solAmount);
      if (solLamports > 0n) {
        tx.add(
          SystemProgram.transfer({
            fromPubkey: payer,
            toPubkey: paymentAddress,
            lamports: solLamports,
          })
        );
      }
    }
  }

  tx.feePayer = payer;
  let blockhash = params.recentBlockhash;
  let lastValidBlockHeight = params.lastValidBlockHeight;

  if (blockhash) {
    tx.recentBlockhash = blockhash;
  } else if (params.connection) {
    const latest = await params.connection.getLatestBlockhash("confirmed");
    blockhash = latest.blockhash;
    lastValidBlockHeight = latest.lastValidBlockHeight;
    tx.recentBlockhash = blockhash;
  }

  return {
    transaction: tx,
    blockhash,
    lastValidBlockHeight,
  };
}

export async function buildV2OnePaymentTransaction(params: {
  transfer: V2Transfer;
  payer: PublicKey;
  connection?: Connection;
  tokenProgramOverride?: PublicKey;
  tokenDecimals?: number;
  recentBlockhash?: string;
}): Promise<Transaction> {
  const bundle = await buildV2OnePaymentBundle(params);
  return bundle.transaction;
}
