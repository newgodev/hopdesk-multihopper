import { describe, expect, it, vi } from "vitest";
import {
  MultiHopperApiError,
  MultiHopperClient,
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
});
