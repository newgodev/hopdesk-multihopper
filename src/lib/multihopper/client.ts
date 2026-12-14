import crypto from "crypto";
import { MULTIHOPPER_ERROR_CATALOG, MULTIHOPPER_ORIGINS } from "./constants";
import type {
  CustomRouteSpec,
  HopBundleId,
  HopLibraryCategory,
  HopLibraryResponse,
  MultiHopperApiErrorBody,
  MultiHopperEnv,
  MultiHopperWebhookEndpoint,
  RouteTemplate,
  V1ConfirmBroadcastRequest,
  V1CreateTransferRequest,
  V1EstimateRequest,
  V1EstimateResponse,
  V1PrepareResponse,
  V1Transfer,
  V1UsageResponse,
  V2CreateTransferRequest,
  V2Transfer,
} from "./types";

export class MultiHopperApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly retryAfterSeconds?: number;
  public readonly remediation: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = "MultiHopperApiError";
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.remediation =
      MULTIHOPPER_ERROR_CATALOG[params.code]?.remediation ??
      "Inspect the error code and request payload against MultiHopper API documentation.";
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        requestId: this.requestId,
        remediation: this.remediation,
        retryAfterSeconds: this.retryAfterSeconds,
      },
    };
  }
}

export interface MultiHopperClientOptions {
  apiKey: string;
  env: MultiHopperEnv;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function resolveServerApiKey(
  env: MultiHopperEnv,
  sessionHeaderKey?: string | null
): string | null {
  const sessionTrimmed = sessionHeaderKey?.trim();
  if (sessionTrimmed) {
    return sessionTrimmed;
  }
  const envSpecific =
    env === "mainnet"
      ? process.env.MULTIHOPPER_MAINNET_API_KEY
      : process.env.MULTIHOPPER_DEVNET_API_KEY;
  if (envSpecific?.trim()) {
    return envSpecific.trim();
  }
  // Never leak a single-key fallback across environments (devnet vs mainnet keys are cluster-bound).
  const defaultEnv: MultiHopperEnv =
    process.env.MULTIHOPPER_ENV === "mainnet" ? "mainnet" : "devnet";
  if (env === defaultEnv && process.env.MULTIHOPPER_API_KEY?.trim()) {
    return process.env.MULTIHOPPER_API_KEY.trim();
  }
  return null;
}

export function parseEnvParam(value?: string | null): MultiHopperEnv {
  if (value === "mainnet" || value === "devnet") {
    return value;
  }
  return process.env.MULTIHOPPER_ENV === "mainnet" ? "mainnet" : "devnet";
}

/**
 * Strict allowlisted MultiHopper REST client covering Solana v1 + v2 endpoints.
 * Enforces official origin allowlist (prevents SSRF) and automatic UUID Idempotency-Key on mutations.
 */
export class MultiHopperClient {
  private readonly apiKey: string;
  private readonly env: MultiHopperEnv;
  private readonly origin: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: MultiHopperClientOptions) {
    if (!options.apiKey.trim()) {
      throw new MultiHopperApiError({
        status: 401,
        code: "MH_001",
        message: "API key is required to invoke live MultiHopper endpoints.",
      });
    }
    this.apiKey = options.apiKey.trim();
    this.env = options.env;
    this.origin = MULTIHOPPER_ORIGINS[options.env];
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 25_000;
  }

  public get environment(): MultiHopperEnv {
    return this.env;
  }

  public get baseV1Url(): string {
    return `${this.origin}/api/v1`;
  }

  public get baseV2Url(): string {
    return `${this.origin}/api/v2`;
  }

  private async request<T>(params: {
    version: "v1" | "v2";
    method: "GET" | "POST" | "PATCH" | "DELETE";
    path: string;
    body?: unknown;
    idempotencyKey?: string;
    query?: Record<string, string | number | boolean | undefined | null>;
  }): Promise<T> {
    const base = params.version === "v1" ? this.baseV1Url : this.baseV2Url;
    const url = new URL(`${base}${params.path}`);

    if (params.query) {
      for (const [k, v] of Object.entries(params.query)) {
        if (v !== undefined && v !== null && v !== "") {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers: Record<string, string> = {
      "x-api-key": this.apiKey,
      Accept: "application/json",
    };

    const isMutation =
      params.method === "POST" ||
      params.method === "PATCH" ||
      params.method === "DELETE";

    if (isMutation) {
      headers["Idempotency-Key"] =
        params.idempotencyKey ?? crypto.randomUUID();
    }

    let serializedBody: string | undefined;
    if (params.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(params.body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: params.method,
        headers,
        body: serializedBody,
        signal: controller.signal,
        cache: "no-store",
      });

      const rawText = await response.text();
      let parsed: unknown = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { raw: rawText };
        }
      }

      if (!response.ok) {
        const errBody = parsed as Partial<MultiHopperApiErrorBody> | null;
        const retryHeader = response.headers.get("retry-after");
        const retryAfterSeconds = retryHeader ? Number(retryHeader) : undefined;
        throw new MultiHopperApiError({
          status: response.status,
          code: errBody?.error?.code ?? `HTTP_${response.status}`,
          message:
            errBody?.error?.message ??
            `MultiHopper API error (${response.status})`,
          requestId: errBody?.error?.requestId,
          retryAfterSeconds: Number.isFinite(retryAfterSeconds)
            ? retryAfterSeconds
            : undefined,
        });
      }

      return parsed as T;
    } catch (error) {
      if (error instanceof MultiHopperApiError) {
        throw error;
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new MultiHopperApiError({
          status: 504,
          code: "MH_091",
          message: `MultiHopper request timed out after ${this.timeoutMs}ms`,
        });
      }
      throw new MultiHopperApiError({
        status: 502,
        code: "MH_091",
        message:
          error instanceof Error
            ? `Network error contacting MultiHopper: ${error.message}`
            : "Unknown network error contacting MultiHopper",
      });
    } finally {
      clearTimeout(timer);
    }
  }

  // --- v1 Endpoints ---

  public estimateTransfer(
    payload: V1EstimateRequest
  ): Promise<V1EstimateResponse> {
    return this.request<V1EstimateResponse>({
      version: "v1",
      method: "POST",
      path: "/transfers/estimate",
      body: payload,
    });
  }

  public createTransferV1(
    payload: V1CreateTransferRequest,
    idempotencyKey?: string
  ): Promise<V1Transfer> {
    return this.request<V1Transfer>({
      version: "v1",
      method: "POST",
      path: "/transfers",
      body: payload,
      idempotencyKey,
    });
  }

  public prepareTransferV1(
    transferId: number | string,
    idempotencyKey?: string
  ): Promise<V1PrepareResponse> {
    return this.request<V1PrepareResponse>({
      version: "v1",
      method: "POST",
      path: `/transfers/${encodeURIComponent(String(transferId))}/prepare`,
      idempotencyKey,
    });
  }

  public confirmBroadcastV1(
    transferId: number | string,
    payload: V1ConfirmBroadcastRequest,
    idempotencyKey?: string
  ): Promise<{ transfer: V1Transfer }> {
    return this.request<{ transfer: V1Transfer }>({
      version: "v1",
      method: "POST",
      path: `/transfers/${encodeURIComponent(
        String(transferId)
      )}/confirm-broadcast`,
      body: payload,
      idempotencyKey,
    });
  }

  public getTransferV1(transferId: number | string): Promise<V1Transfer> {
    return this.request<V1Transfer>({
      version: "v1",
      method: "GET",
      path: `/transfers/${encodeURIComponent(String(transferId))}`,
    });
  }

  public getTransferV1ByExternalId(externalId: string): Promise<V1Transfer> {
    return this.request<V1Transfer>({
      version: "v1",
      method: "GET",
      path: `/transfers/by-external/${encodeURIComponent(externalId)}`,
    });
  }

  public listTransfersV1(params?: {
    status?: string;
    fromDate?: string;
    toDate?: string;
    externalId?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: V1Transfer[];
    pagination: { total: number; limit: number; offset: number };
  }> {
    return this.request({
      version: "v1",
      method: "GET",
      path: "/transfers",
      query: params,
    });
  }

  public getHopLibrary(params?: {
    category?: HopLibraryCategory;
    bundle?: HopBundleId;
    canEndRoute?: boolean;
  }): Promise<HopLibraryResponse> {
    return this.request<HopLibraryResponse>({
      version: "v1",
      method: "GET",
      path: "/hop-library",
      query: params,
    });
  }

  public listRouteTemplates(name?: string): Promise<RouteTemplate[] | { items: RouteTemplate[] }> {
    return this.request({
      version: "v1",
      method: "GET",
      path: "/route-templates",
      query: name ? { name } : undefined,
    });
  }

  public createRouteTemplate(payload: {
    name: string;
    description?: string | null;
    route: CustomRouteSpec;
  }): Promise<RouteTemplate> {
    return this.request<RouteTemplate>({
      version: "v1",
      method: "POST",
      path: "/route-templates",
      body: payload,
    });
  }

  public updateRouteTemplate(
    templateId: number | string,
    payload: {
      name?: string;
      description?: string | null;
      route?: CustomRouteSpec;
    }
  ): Promise<RouteTemplate> {
    return this.request<RouteTemplate>({
      version: "v1",
      method: "PATCH",
      path: `/route-templates/${encodeURIComponent(String(templateId))}`,
      body: payload,
    });
  }

  public getRouteTemplate(
    templateId: number | string
  ): Promise<RouteTemplate> {
    return this.request<RouteTemplate>({
      version: "v1",
      method: "GET",
      path: `/route-templates/${encodeURIComponent(String(templateId))}`,
    });
  }

  public deleteRouteTemplate(
    templateId: number | string
  ): Promise<{ deleted: boolean }> {
    return this.request<{ deleted: boolean }>({
      version: "v1",
      method: "DELETE",
      path: `/route-templates/${encodeURIComponent(String(templateId))}`,
    });
  }

  public listWebhooks(): Promise<{ items: MultiHopperWebhookEndpoint[] }> {
    return this.request<{ items: MultiHopperWebhookEndpoint[] }>({
      version: "v1",
      method: "GET",
      path: "/webhooks",
    });
  }

  public registerWebhook(
    payload: { url: string; events?: string[] },
    idempotencyKey?: string
  ): Promise<MultiHopperWebhookEndpoint> {
    return this.request<MultiHopperWebhookEndpoint>({
      version: "v1",
      method: "POST",
      path: "/webhooks",
      body: payload,
      idempotencyKey,
    });
  }

  public deleteWebhook(
    endpointId: number | string,
    idempotencyKey?: string
  ): Promise<{ deleted: boolean }> {
    return this.request<{ deleted: boolean }>({
      version: "v1",
      method: "DELETE",
      path: `/webhooks/${encodeURIComponent(String(endpointId))}`,
      idempotencyKey,
    });
  }

  public getUsage(params?: {
    fromDate?: string;
    toDate?: string;
  }): Promise<V1UsageResponse> {
    return this.request<V1UsageResponse>({
      version: "v1",
      method: "GET",
      path: "/usage",
      query: params,
    });
  }

  // --- v2 Solana One-Payment Endpoints ---

  public createTransferV2(
    payload: V2CreateTransferRequest,
    idempotencyKey?: string
  ): Promise<V2Transfer> {
    return this.request<V2Transfer>({
      version: "v2",
      method: "POST",
      path: "/solana/transfers",
      body: payload,
      idempotencyKey,
    });
  }

  public getTransferV2(transferId: string): Promise<V2Transfer> {
    return this.request<V2Transfer>({
      version: "v2",
      method: "GET",
      path: `/solana/transfers/${encodeURIComponent(transferId)}`,
    });
  }

  public listTransfersV2(limit = 20): Promise<{ transfers: V2Transfer[] }> {
    return this.request<{ transfers: V2Transfer[] }>({
      version: "v2",
      method: "GET",
      path: "/solana/transfers",
      query: { limit },
    });
  }
}
