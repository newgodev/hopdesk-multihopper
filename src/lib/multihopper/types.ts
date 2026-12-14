export type MultiHopperEnv = "mainnet" | "devnet";

export type HopLibraryCategory =
  | "cex"
  | "dex"
  | "famous"
  | "kol"
  | "contracts"
  | "other";

export type HopBundleId =
  | "cex"
  | "dex"
  | "exchanges"
  | "kol"
  | "contracts"
  | "mix";

export interface HopLibraryWallet {
  address: string;
  label: string;
  category: HopLibraryCategory;
  canEndRoute: boolean;
}

export interface HopLibraryBundle {
  id: HopBundleId;
  categories: HopLibraryCategory[];
  available: number;
}

export interface HopLibraryResponse {
  wallets: HopLibraryWallet[];
  bundles: HopLibraryBundle[];
  categories: HopLibraryCategory[];
}

export type CustomHopSpec =
  | { wallet: string; waitSeconds: number }
  | { bundle: HopBundleId; waitSeconds: number };

export interface CustomRouteSpec {
  hops: CustomHopSpec[];
}

export interface RouteTemplate {
  id: number;
  name: string;
  description: string | null;
  route: CustomRouteSpec;
  arrivalSeconds: number;
  usableFor: {
    recipientWallet: boolean;
    destinations: boolean;
  };
  problems: {
    recipientWallet?: string[];
    destinations?: string[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface V1DestinationInput {
  wallet: string;
  amountRaw: string;
}

export interface V1EstimateRequest {
  tokenMint: string;
  amountRaw: string;
  tokenDecimals?: number;
  hops?: number;
  destinationCount?: number;
  arrivalSeconds?: number;
  route?: CustomRouteSpec;
  routeTemplateId?: number;
  tokenPriceUsd?: number;
}

export interface V1SolBreakdown {
  routeInitRentLamports: number;
  orchestratorRentLamports: number;
  ataRentLamports: number;
  transactionFeesLamports: number;
  priorityFeesLamports: number;
  protocolFlatFeeLamports: number;
  screeningFeeLamports: number;
  dispersionRentLamports: number;
}

export interface V1EstimateResponse {
  tier: string;
  tierIndex: number;
  percentFeeBps: number;
  percentFeeRaw: string;
  flatFeeLamportsPerHop: number;
  flatFeeLamportsPerRoute: number;
  totalFlatFeeLamports: number;
  integratorPercentShare: string;
  integratorFlatShare: number;
  usdEquivalent: number;
  usdValueMicros: string;
  priceSource: "onchain_pool" | "override" | "oracle" | "simulated";
  hopAmountRaw: string;
  cappedAtTierBoundary: boolean;
  destinationCount: number | null;
  isTestMode: boolean;
  tokens: {
    amountRaw: string;
    feeRaw: string;
    netDeliveredRaw: string;
    decimals: number;
  };
  sol: {
    requiredSolUpFrontLamports: number;
    minTransferAmountLamports: number;
    breakdown: V1SolBreakdown;
    refundableLamports: number;
    netCostLamports: number;
  };
  route?: {
    hopCount: number;
    arrivalSeconds: number;
  };
}

export interface V1CreateTransferRequest {
  tokenMint: string;
  amountRaw: string;
  amountTokens: string;
  tokenDecimals?: number;
  tokenSymbol?: string;
  sourceOwner: string;
  recipientWallet?: string;
  destinations?: V1DestinationInput[];
  hops?: number;
  arrivalSeconds?: number;
  route?: CustomRouteSpec;
  routeTemplateId?: number;
  externalId?: string;
  tokenPriceUsd?: number;
}

export interface V1ResolvedHop {
  index: number;
  address: string;
  label: string | null;
  category: HopLibraryCategory | null;
  scheduledAt: string;
  executedAt: string | null;
  txSignature: string | null;
}

export interface V1DestinationPayout {
  wallet: string;
  amountRaw: string;
  status: "pending" | "paid";
  payoutSignature: string | null;
  paidAt: string | null;
}

export type V1TransferStatus =
  | "quote"
  | "awaiting_signature"
  | "processing"
  | "active"
  | "completed"
  | "failed"
  | "expired"
  | "refunded";

export type V1TransferPhase =
  | "quoted"
  | "deploying"
  | "executing"
  | "settled"
  | "failed"
  | "recoverable"
  | "rescued"
  | "reclaimed"
  | "expired";

export interface V1Transfer {
  id: number;
  externalId?: string | null;
  supportBundleId?: string | null;
  tokenMint: string;
  amountRaw: string;
  amountTokens?: string;
  sourceOwner?: string;
  recipientWallet?: string | null;
  destinationCount?: number | null;
  destinations?: V1DestinationPayout[] | null;
  recipientReceivesRaw?: string;
  fundingStrategy?: string;
  hops?: number;
  arrivalSeconds?: number;
  pricingTier?: string;
  percentFeeBps?: number;
  percentFeeRaw?: string;
  flatFeeLamportsPerHop?: number;
  totalFlatFeeLamports?: number;
  status: V1TransferStatus;
  phase?: V1TransferPhase;
  isTest?: boolean;
  quotedAt?: string;
  expiresAt?: string;
  createdAt?: string;
  route?: {
    hops: V1ResolvedHop[];
  };
  progress?: {
    hopsCompleted: number;
    hopsTotal: number;
  };
  lastError?: {
    code: string;
    message: string;
    at: string;
  } | null;
  recovery?: {
    canRescue: boolean;
    rescuableLamports: number;
    rescuableAccounts: Array<{ kind: string; lamports: number }>;
    canReclaimRent: boolean;
    reclaimableLamports: number;
  } | null;
  signatures?: {
    routeInit: string[];
    sessionInit: string[];
    hops: string[];
  };
}

export interface V1PreparedTxs {
  keeperFundingTx: string | null;
  routeInitTxs: Array<{ base64: string } | string>;
  orchestratorInitTx: string | null;
  sessionInitTxs: string[];
  dispersionInitTxs: string[];
  recentBlockhash: string;
  lastValidBlockHeight: number;
  resume: {
    routeAlreadyDeployed: boolean;
    existingHopCount: number;
    totalHops: number;
    orchestratorAlreadyInitialized: boolean;
    completedStepIndices: number[];
    totalSteps: number;
    keeperAlreadyFunded: boolean;
    dispersion: {
      totalDestinations: number;
      orchestratorInitialized: boolean;
      stepsInitialized: number;
      routeExitBound: boolean;
    } | null;
    nothingToDo: boolean;
  };
}

export interface V1PrepareResponse {
  transfer: V1Transfer;
  preparedTxs: V1PreparedTxs;
}

export interface V1ConfirmBroadcastRequest {
  routeInitSignatures: string[];
  keeperFundingSignature?: string;
  orchestratorInitSignature?: string;
  sessionInitSignatures?: string[];
  dispersionInitSignatures?: string[];
}

export interface V1UsageResponse {
  totalTransfers: number;
  completedTransfers: number;
  failedTransfers: number;
  totalVolumeRaw: string;
  totalFlatFeeEarned: number;
  tokenFeesEarned: Array<{
    tokenMint: string;
    tokenDecimals: number;
    amountRaw: string;
  }>;
  totalPayouts: number;
  isTestMode: boolean;
}

export interface V2DestinationInput {
  address: string;
  amount: string;
}

export interface V2RevolverConfig {
  fragments: number;
  minGapSeconds: number;
  maxGapSeconds: number;
}

export interface V2CreateTransferRequest {
  payer?: string;
  refundAddress: string;
  amount: string;
  tokenMint?: string;
  destination?: string;
  destinations?: V2DestinationInput[];
  hopCount?: number;
  arrivalTime?: string;
  revolver?: V2RevolverConfig;
  referenceId?: string;
}

export type V2TransferStatus =
  | "awaiting_payment"
  | "screening"
  | "in_transit"
  | "paying"
  | "delivered"
  | "refunded"
  | "payment_window_closed"
  | "completed"
  | "failed";

export interface V2Transfer {
  transferId: string;
  referenceId: string | null;
  status: V2TransferStatus;
  amount: string;
  tokenMint: string | null;
  refundAddress: string;
  payer?: string;
  screening?: {
    screens: number;
    feeLamports: string;
  };
  fees?: {
    platformFee: string;
    hopFeeLamports: string;
    networkFeeLamports: string;
    screeningFeeLamports: string;
    intermediateHops: number;
  };
  refundReason?: "screening_refused" | "payer_mismatch" | "multiple_payers";
  createdAt: string;
  deadline: string;
  payment?: {
    address: string;
    tokenAccount?: string;
    amount: string;
    solAmount?: string;
    received: string;
    payBy: string;
  };
  progress?: {
    hops: { done: number; total: number };
    payouts: { paid: number; total: number };
  };
}

export interface MultiHopperApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}

export interface TokenPreset {
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
  defaultPriceUsd: number;
  isNativeSol: boolean;
}

export interface MultiHopperWebhookEndpoint {
  id: number;
  url: string;
  events: string[];
  isActive?: boolean;
  secret?: string;
  createdAt?: string;
}

export interface WebhookEventRecord {
  id: string;
  receivedAt: string;
  event: string;
  signatureValid: boolean;
  source: "server_verified" | "local_sandbox";
  payload: Record<string, unknown>;
}
