import { describe, expect, it, vi } from "vitest";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  buildV2OnePaymentBundle,
  buildV2OnePaymentTransaction,
  deserializeSolanaTx,
  executeV1PreparedBundle,
} from "@/lib/solana/transactions";
import { USDC_MAINNET_MINT } from "@/lib/multihopper/constants";
import type { V1PreparedTxs, V2Transfer } from "@/lib/multihopper/types";

const DUMMY_BLOCKHASH = "11111111111111111111111111111111";

function makeBase64VersionedTx(payer: Keypair): string {
  const ix = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: Keypair.generate().publicKey,
    lamports: 1000,
  });
  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: DUMMY_BLOCKHASH,
    instructions: [ix],
  }).compileToV0Message();
  const vtx = new VersionedTransaction(msg);
  return Buffer.from(vtx.serialize()).toString("base64");
}

function makeBase64LegacyTx(payer: Keypair): string {
  const tx = new Transaction({
    feePayer: payer.publicKey,
    recentBlockhash: DUMMY_BLOCKHASH,
  }).add(
    SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      toPubkey: Keypair.generate().publicKey,
      lamports: 2000,
    })
  );
  return tx.serialize({ requireAllSignatures: false }).toString("base64");
}

describe("Solana transaction helpers (v1 ordered bundle + v2 one-payment)", () => {
  it("deserializes versioned and legacy prepared transactions accurately", () => {
    const payer = Keypair.generate();
    const vtxB64 = makeBase64VersionedTx(payer);
    const legB64 = makeBase64LegacyTx(payer);

    const vtx = deserializeSolanaTx(vtxB64, "versioned");
    expect(vtx).toBeInstanceOf(VersionedTransaction);

    const leg = deserializeSolanaTx(legB64, "legacy");
    expect(leg).toBeInstanceOf(Transaction);
  });

  it("broadcasts v1 bundle in strict documented order with two-phase confirm-broadcast", async () => {
    const payer = Keypair.generate();
    const callOrder: string[] = [];
    let txCounter = 0;

    const preparedTxs: V1PreparedTxs = {
      keeperFundingTx: makeBase64VersionedTx(payer),
      routeInitTxs: [{ base64: makeBase64VersionedTx(payer) }],
      orchestratorInitTx: makeBase64LegacyTx(payer),
      sessionInitTxs: [makeBase64VersionedTx(payer)],
      dispersionInitTxs: [makeBase64VersionedTx(payer)],
      recentBlockhash: DUMMY_BLOCKHASH,
      lastValidBlockHeight: 999_999,
      resume: {
        routeAlreadyDeployed: false,
        existingHopCount: 0,
        totalHops: 3,
        orchestratorAlreadyInitialized: false,
        completedStepIndices: [],
        totalSteps: 3,
        keeperAlreadyFunded: false,
        dispersion: {
          totalDestinations: 2,
          orchestratorInitialized: false,
          stepsInitialized: 0,
          routeExitBound: false,
        },
        nothingToDo: false,
      },
    };

    const fakeConnection = {
      sendRawTransaction: vi.fn().mockImplementation(async () => {
        txCounter += 1;
        const sig = `sig_${txCounter}`;
        callOrder.push(`send:${sig}`);
        return sig;
      }),
      confirmTransaction: vi.fn().mockImplementation(async ({ signature }) => {
        callOrder.push(`confirm:${signature}`);
        return { value: { err: null } };
      }),
    } as unknown as Connection;

    const signTransaction = vi.fn().mockImplementation(async (tx) => {
      if (tx instanceof VersionedTransaction) {
        tx.sign([payer]);
      } else {
        tx.partialSign(payer);
      }
      return tx;
    });

    const confirmBroadcast = vi.fn().mockImplementation(async (payload) => {
      callOrder.push(
        payload.routeInitSignatures.length === 0
          ? "api:confirm-keeper"
          : "api:confirm-final"
      );
      return { transfer: { status: "processing" } };
    });

    const result = await executeV1PreparedBundle({
      preparedTxs,
      connection: fakeConnection,
      signTransaction,
      confirmBroadcast,
    });

    expect(result.keeperFundingSignature).toBe("sig_1");
    expect(result.routeInitSignatures).toEqual(["sig_2"]);
    expect(result.orchestratorInitSignature).toBe("sig_3");
    expect(result.sessionInitSignatures).toEqual(["sig_4"]);
    expect(result.dispersionInitSignatures).toEqual(["sig_5"]);
    expect(result.finalStatus).toBe("processing");

    // Verify exact documented ordering: keeperFunding -> confirm-keeper -> route -> orchestrator -> session -> dispersion -> confirm-final
    expect(callOrder).toEqual([
      "send:sig_1",
      "confirm:sig_1",
      "api:confirm-keeper",
      "send:sig_2",
      "confirm:sig_2",
      "send:sig_3",
      "confirm:sig_3",
      "send:sig_4",
      "confirm:sig_4",
      "send:sig_5",
      "confirm:sig_5",
      "api:confirm-final",
    ]);
  });

  it("skips already-landed groups cleanly on resume", async () => {
    const payer = Keypair.generate();
    const preparedTxs: V1PreparedTxs = {
      keeperFundingTx: null,
      routeInitTxs: [],
      orchestratorInitTx: null,
      sessionInitTxs: [],
      dispersionInitTxs: [makeBase64VersionedTx(payer)],
      recentBlockhash: DUMMY_BLOCKHASH,
      lastValidBlockHeight: 999_999,
      resume: {
        routeAlreadyDeployed: true,
        existingHopCount: 3,
        totalHops: 3,
        orchestratorAlreadyInitialized: true,
        completedStepIndices: [0, 1, 2],
        totalSteps: 3,
        keeperAlreadyFunded: true,
        dispersion: {
          totalDestinations: 2,
          orchestratorInitialized: true,
          stepsInitialized: 2,
          routeExitBound: false,
        },
        nothingToDo: false,
      },
    };

    const fakeConnection = {
      sendRawTransaction: vi.fn().mockResolvedValue("sig_disp"),
      confirmTransaction: vi.fn().mockResolvedValue({ value: { err: null } }),
    } as unknown as Connection;

    const signTransaction = vi.fn().mockImplementation(async (tx) => {
      if (tx instanceof VersionedTransaction) tx.sign([payer]);
      return tx;
    });
    const confirmBroadcast = vi
      .fn()
      .mockResolvedValue({ transfer: { status: "processing" } });

    const res = await executeV1PreparedBundle({
      preparedTxs,
      connection: fakeConnection,
      signTransaction,
      confirmBroadcast,
    });

    expect(confirmBroadcast).toHaveBeenCalledTimes(1);
    expect(res.dispersionInitSignatures).toEqual(["sig_disp"]);
    expect(res.keeperFundingSignature).toBeUndefined();
  });

  it("builds a single atomic transaction for v2 SOL and v2 SPL + SOL fee payments", async () => {
    const payer = Keypair.generate().publicKey;
    const intake = Keypair.generate().publicKey;
    const intakeTokenAcc = Keypair.generate().publicKey;

    const solTransfer: V2Transfer = {
      transferId: "abc123",
      referenceId: "ref-sol",
      status: "awaiting_payment",
      amount: "2000000000",
      tokenMint: null,
      refundAddress: payer.toBase58(),
      createdAt: new Date().toISOString(),
      deadline: new Date().toISOString(),
      payment: {
        address: intake.toBase58(),
        amount: "2012004556",
        received: "0",
        payBy: new Date().toISOString(),
      },
    };

    const solTx = await buildV2OnePaymentTransaction({
      transfer: solTransfer,
      payer,
      recentBlockhash: DUMMY_BLOCKHASH,
    });
    expect(solTx.instructions).toHaveLength(1);
    expect(solTx.instructions[0]!.programId.equals(SystemProgram.programId)).toBe(
      true
    );

    const splTransfer: V2Transfer = {
      transferId: "def456",
      referenceId: "ref-usdc",
      status: "awaiting_payment",
      amount: "1000000000",
      tokenMint: USDC_MAINNET_MINT,
      refundAddress: payer.toBase58(),
      createdAt: new Date().toISOString(),
      deadline: new Date().toISOString(),
      payment: {
        address: intake.toBase58(),
        tokenAccount: intakeTokenAcc.toBase58(),
        amount: "1005000000",
        solAmount: "3500000",
        received: "0",
        payBy: new Date().toISOString(),
      },
    };

    const splTx = await buildV2OnePaymentTransaction({
      transfer: splTransfer,
      payer,
      tokenProgramOverride: TOKEN_PROGRAM_ID,
      recentBlockhash: DUMMY_BLOCKHASH,
    });
    expect(splTx.instructions).toHaveLength(2);
    expect(splTx.instructions[0]!.programId.equals(TOKEN_PROGRAM_ID)).toBe(true);
    expect(
      splTx.instructions[1]!.programId.equals(SystemProgram.programId)
    ).toBe(true);

    // Also verifies Token-2022 program override
    const t22Tx = await buildV2OnePaymentTransaction({
      transfer: splTransfer,
      payer,
      tokenProgramOverride: TOKEN_2022_PROGRAM_ID,
      recentBlockhash: DUMMY_BLOCKHASH,
    });
    expect(t22Tx.instructions[0]!.programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(
      true
    );
    expect(new PublicKey(t22Tx.feePayer!).equals(payer)).toBe(true);

    // Checked transfer bundle returns matching blockhash metadata and uses TransferChecked (4 account keys incl. mint)
    const checkedBundle = await buildV2OnePaymentBundle({
      transfer: splTransfer,
      payer,
      tokenProgramOverride: TOKEN_2022_PROGRAM_ID,
      tokenDecimals: 6,
      recentBlockhash: DUMMY_BLOCKHASH,
      lastValidBlockHeight: 123_456,
    });
    expect(checkedBundle.blockhash).toBe(DUMMY_BLOCKHASH);
    expect(checkedBundle.lastValidBlockHeight).toBe(123_456);
    expect(checkedBundle.transaction.instructions[0]!.keys).toHaveLength(4);
  });

  it("emits an error stage event when a mid-bundle transaction fails on-chain", async () => {
    const payer = Keypair.generate();
    const events: Array<{ stage: string; status: string }> = [];
    const preparedTxs: V1PreparedTxs = {
      keeperFundingTx: makeBase64VersionedTx(payer),
      routeInitTxs: [],
      orchestratorInitTx: null,
      sessionInitTxs: [],
      dispersionInitTxs: [],
      recentBlockhash: DUMMY_BLOCKHASH,
      lastValidBlockHeight: 999_999,
      resume: {
        routeAlreadyDeployed: true,
        existingHopCount: 3,
        totalHops: 3,
        orchestratorAlreadyInitialized: true,
        completedStepIndices: [0, 1, 2],
        totalSteps: 3,
        keeperAlreadyFunded: false,
        dispersion: null,
        nothingToDo: false,
      },
    };
    const fakeConnection = {
      sendRawTransaction: vi.fn().mockResolvedValue("sig_fail"),
      confirmTransaction: vi
        .fn()
        .mockResolvedValue({ value: { err: { InstructionError: [0, "Custom"] } } }),
    } as unknown as Connection;
    const signTransaction = vi.fn().mockImplementation(async (tx) => {
      if (tx instanceof VersionedTransaction) tx.sign([payer]);
      return tx;
    });

    await expect(
      executeV1PreparedBundle({
        preparedTxs,
        connection: fakeConnection,
        signTransaction,
        confirmBroadcast: vi.fn(),
        onProgress: (ev) => events.push({ stage: ev.stage, status: ev.status }),
      })
    ).rejects.toThrow(/On-chain transaction failed/);

    expect(
      events.some((e) => e.stage === "keeper_funding" && e.status === "error")
    ).toBe(true);
  });
});
