import { describe, expect, it, vi } from "vitest";
import {
  MultiHopperApiError,
  MultiHopperClient,
  resolveServerApiKey,
} from "@/lib/multihopper/client";
import { SOLANA_NATIVE_MINT } from "@/lib/multihopper/constants";

describe("MultiHopperClient", () => {
  it("routes devnet and mainnet requests strictly to official origins with Idempotency-Key", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          tier: "tier_2",
          tierIndex: 2,
          percentFeeBps: 50,
          hopAmountRaw: "993905472",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const client = new MultiHopperClient({
      apiKey: "mh_test_secret_123",
      env: "devnet",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await client.estimateTransfer({
      tokenMint: SOLANA_NATIVE_MINT,
      amountRaw: "1000000000",
      tokenDecimals: 9,
      hops: 3,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = mockFetch.mock.calls[0]!;
    expect(calledUrl).toBe(
      "https://devnet.multihopper.com/api/v1/transfers/estimate"
    );
    expect(calledInit.method).toBe("POST");
    expect(calledInit.headers["x-api-key"]).toBe("mh_test_secret_123");
    expect(calledInit.headers["Idempotency-Key"]).toMatch(
      /^[a-zA-Z0-9._-]{8,64}$/
    );
  });

  it("calls v2 Solana endpoints on mainnet with custom Idempotency-Key", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          transferId: "3f9c0001",
          status: "awaiting_payment",
        }),
        { status: 201 }
      )
    );

    const client = new MultiHopperClient({
      apiKey: "mh_live_abc",
      env: "mainnet",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const res = await client.createTransferV2(
      {
        refundAddress: "7pBqizvE8vQZ29F49NWSu9cho3s7M9SqJyNN1UoQyQ2u",
        amount: "200000000",
        destination: "3UdgSTpcUbiBSmgdPBiVHRMbcDS731kMT6bAQQZgE3c4",
        hopCount: 3,
      },
      "order-idemp-1042"
    );

    expect(res.transferId).toBe("3f9c0001");
    const [calledUrl, calledInit] = mockFetch.mock.calls[0]!;
    expect(calledUrl).toBe("https://multihopper.com/api/v2/solana/transfers");
    expect(calledInit.headers["Idempotency-Key"]).toBe("order-idemp-1042");
  });

  it("parses structured MH_XXX errors and Retry-After headers", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "MH_004",
            message: "Rate limit exceeded",
            requestId: "req-429",
          },
        }),
        { status: 429, headers: { "Retry-After": "12" } }
      )
    );

    const client = new MultiHopperClient({
      apiKey: "mh_live_abc",
      env: "mainnet",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await expect(client.getUsage()).rejects.toMatchObject({
      name: "MultiHopperApiError",
      status: 429,
      code: "MH_004",
      requestId: "req-429",
      retryAfterSeconds: 12,
    });
  });

  it("throws MH_001 immediately if constructed with empty API key", () => {
    expect(
      () => new MultiHopperClient({ apiKey: "   ", env: "devnet" })
    ).toThrow(MultiHopperApiError);
  });

  it("isolates fallback MULTIHOPPER_API_KEY strictly to its configured MULTIHOPPER_ENV", () => {
    const prevEnv = process.env.MULTIHOPPER_ENV;
    const prevKey = process.env.MULTIHOPPER_API_KEY;
    const prevDev = process.env.MULTIHOPPER_DEVNET_API_KEY;
    const prevMain = process.env.MULTIHOPPER_MAINNET_API_KEY;
    try {
      delete process.env.MULTIHOPPER_DEVNET_API_KEY;
      delete process.env.MULTIHOPPER_MAINNET_API_KEY;
      process.env.MULTIHOPPER_ENV = "mainnet";
      process.env.MULTIHOPPER_API_KEY = "mh_live_prod_only";

      expect(resolveServerApiKey("mainnet")).toBe("mh_live_prod_only");
      expect(resolveServerApiKey("devnet")).toBeNull();
    } finally {
      if (prevEnv === undefined) delete process.env.MULTIHOPPER_ENV;
      else process.env.MULTIHOPPER_ENV = prevEnv;
      if (prevKey === undefined) delete process.env.MULTIHOPPER_API_KEY;
      else process.env.MULTIHOPPER_API_KEY = prevKey;
      if (prevDev === undefined) delete process.env.MULTIHOPPER_DEVNET_API_KEY;
      else process.env.MULTIHOPPER_DEVNET_API_KEY = prevDev;
      if (prevMain === undefined) delete process.env.MULTIHOPPER_MAINNET_API_KEY;
      else process.env.MULTIHOPPER_MAINNET_API_KEY = prevMain;
    }
  });

  it("supports webhook CRUD and route template lookup endpoints with Idempotency-Key", async () => {
    const mockFetch = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ items: [] }), { status: 200 })
    );
    const client = new MultiHopperClient({
      apiKey: "mh_live_wh",
      env: "mainnet",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await client.listWebhooks();
    await client.registerWebhook({
      url: "https://hopdesk.example.com/api/webhooks/multihopper",
    });
    await client.deleteWebhook(7);
    await client.getRouteTemplate(5);

    expect(mockFetch.mock.calls[0]![0]).toBe("https://multihopper.com/api/v1/webhooks");
    expect(mockFetch.mock.calls[1]![1].method).toBe("POST");
    expect(mockFetch.mock.calls[1]![1].headers["Idempotency-Key"]).toBeTruthy();
    expect(mockFetch.mock.calls[2]![0]).toBe("https://multihopper.com/api/v1/webhooks/7");
    expect(mockFetch.mock.calls[2]![1].method).toBe("DELETE");
    expect(mockFetch.mock.calls[3]![0]).toBe("https://multihopper.com/api/v1/route-templates/5");
  });
});
