import { describe, expect, it, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as estimatePost } from "@/app/api/multihopper/estimate/route";
import { POST as createV1Post } from "@/app/api/multihopper/transfers/route";
import { POST as createV2Post } from "@/app/api/multihopper/v2/transfers/route";
import { POST as confirmBroadcastPost } from "@/app/api/multihopper/transfers/[id]/confirm-broadcast/route";
import { POST as routeTemplatesPost } from "@/app/api/multihopper/route-templates/route";
import { PATCH as routeTemplatePatch } from "@/app/api/multihopper/route-templates/[id]/route";
import { POST as registerWebhookPost } from "@/app/api/multihopper/webhooks/route";
import { GET as hopLibraryGet } from "@/app/api/multihopper/hop-library/route";
import {
  GET as webhookGet,
  POST as webhookPost,
} from "@/app/api/webhooks/multihopper/route";
import { SOLANA_NATIVE_MINT } from "@/lib/multihopper/constants";
import {
  clearRecentWebhookEvents,
  signWebhookPayload,
} from "@/lib/multihopper/webhook";

describe("Next.js API Route Handlers integration", () => {
  beforeEach(() => {
    delete process.env.MULTIHOPPER_API_KEY;
    delete process.env.MULTIHOPPER_DEVNET_API_KEY;
    delete process.env.MULTIHOPPER_MAINNET_API_KEY;
    delete process.env.MULTIHOPPER_WEBHOOK_SECRET;
    clearRecentWebhookEvents();
  });

  it("GET /api/health reports readiness and configured rewards wallet", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.service).toBe("hopdesk-multihopper");
    expect(data.rewardsWallet).toBeTruthy();
  });

  it("POST /api/multihopper/estimate returns transparent simulation without API key and rejects invalid bodies", async () => {
    const req = new NextRequest("http://localhost:3000/api/multihopper/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        env: "devnet",
        tokenMint: SOLANA_NATIVE_MINT,
        amountRaw: "1000000000",
        tokenDecimals: 9,
        hops: 3,
        tokenPriceUsd: 120,
      }),
    });

    const res = await estimatePost(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.mode).toBe("simulation");
    expect(data.estimate.hopAmountRaw).toBe("993905472");

    const badReq = new NextRequest(
      "http://localhost:3000/api/multihopper/estimate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenMint: "short",
          amountRaw: "not-a-number",
        }),
      }
    );
    const badRes = await estimatePost(badReq);
    expect(badRes.status).toBe(400);
    const badData = await badRes.json();
    expect(badData.error.code).toBe("BAD_REQUEST");

    const malformedJsonReq = new NextRequest(
      "http://localhost:3000/api/multihopper/estimate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-valid-json}",
      }
    );
    const malformedRes = await estimatePost(malformedJsonReq);
    expect(malformedRes.status).toBe(400);
    expect((await malformedRes.json()).error.code).toBe("BAD_REQUEST");
  });

  it("POST /api/multihopper/transfers returns structured 401 MH_001 when no API key is configured", async () => {
    const req = new NextRequest("http://localhost:3000/api/multihopper/transfers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ env: "devnet" }),
    });
    const res = await createV1Post(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error.code).toBe("MH_001");
  });

  it("GET /api/multihopper/hop-library filters preview wallets accurately", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/multihopper/hop-library?env=mainnet&bundle=cex&canEndRoute=true"
    );
    const res = await hopLibraryGet(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.mode).toBe("simulation");
    expect(data.wallets.length).toBeGreaterThan(0);
    expect(
      data.wallets.every(
        (w: { category: string; canEndRoute: boolean }) =>
          w.category === "cex" && w.canEndRoute === true
      )
    ).toBe(true);
  });

  it("POST /api/webhooks/multihopper enforces HMAC-SHA256 verification and records valid deliveries", async () => {
    const secret = "whsec_unit_test_secret";
    const body = JSON.stringify({
      event: "solana_transfer.delivered",
      transferId: "tx_99",
    });
    const validSig = signWebhookPayload(body, secret);

    // 503 when neither server secret nor test header is supplied
    const unconfiguredReq = new NextRequest(
      "http://localhost:3000/api/webhooks/multihopper",
      {
        method: "POST",
        headers: { "x-multihopper-signature": validSig },
        body,
      }
    );
    expect((await webhookPost(unconfiguredReq)).status).toBe(503);

    // 401 on invalid signature
    const badSigReq = new NextRequest(
      "http://localhost:3000/api/webhooks/multihopper",
      {
        method: "POST",
        headers: {
          "x-multihopper-signature": "0".repeat(64),
          "x-hopdesk-test-secret": secret,
        },
        body,
      }
    );
    expect((await webhookPost(badSigReq)).status).toBe(401);

    // 200 on valid signature
    const okReq = new NextRequest(
      "http://localhost:3000/api/webhooks/multihopper",
      {
        method: "POST",
        headers: {
          "x-multihopper-signature": validSig,
          "x-hopdesk-test-secret": secret,
        },
        body,
      }
    );
    const okRes = await webhookPost(okReq);
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.received).toBe(true);
    expect(okData.event).toBe("solana_transfer.delivered");

    expect(okData.source).toBe("local_sandbox");

    const listRes = await webhookGet();
    const listData = await listRes.json();
    expect(listData.events).toHaveLength(1);
    expect(listData.events[0].source).toBe("local_sandbox");

    // Valid HMAC over JSON "null" must return 400 INVALID_JSON (never 500)
    const nullSig = signWebhookPayload("null", secret);
    const nullPayloadReq = new NextRequest(
      "http://localhost:3000/api/webhooks/multihopper",
      {
        method: "POST",
        headers: {
          "x-multihopper-signature": nullSig,
          "x-hopdesk-test-secret": secret,
        },
        body: "null",
      }
    );
    const nullPayloadRes = await webhookPost(nullPayloadReq);
    expect(nullPayloadRes.status).toBe(400);
    expect((await nullPayloadRes.json()).error.code).toBe("INVALID_JSON");
  });

  it("rejects zero amountRaw, conflicting route+hops, devnet bundles (MH_019), and JSON null bodies with 400 instead of 500", async () => {
    const zeroAmtReq = new NextRequest("http://localhost:3000/api/multihopper/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tokenMint: SOLANA_NATIVE_MINT,
        amountRaw: "0",
        hops: 3,
      }),
    });
    expect((await estimatePost(zeroAmtReq)).status).toBe(400);

    const conflictReq = new NextRequest("http://localhost:3000/api/multihopper/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        env: "mainnet",
        tokenMint: SOLANA_NATIVE_MINT,
        amountRaw: "1000000000",
        hops: 3,
        route: {
          hops: [
            { bundle: "cex", waitSeconds: 60 },
            { bundle: "dex", waitSeconds: 60 },
          ],
        },
      }),
    });
    expect((await estimatePost(conflictReq)).status).toBe(400);

    const devnetBundleReq = new NextRequest("http://localhost:3000/api/multihopper/estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        env: "devnet",
        tokenMint: SOLANA_NATIVE_MINT,
        amountRaw: "1000000000",
        route: {
          hops: [
            { bundle: "cex", waitSeconds: 60 },
            { bundle: "dex", waitSeconds: 60 },
          ],
        },
      }),
    });
    const devnetBundleRes = await estimatePost(devnetBundleReq);
    expect(devnetBundleRes.status).toBe(400);
    expect((await devnetBundleRes.json()).error.code).toBe("MH_019");

    // Non-object JSON bodies (null) must return 400 across all mutation endpoints
    const makeNullReq = (url: string, method = "POST") =>
      new NextRequest(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: "null",
      });

    expect((await createV1Post(makeNullReq("http://localhost:3000/api/multihopper/transfers"))).status).toBe(400);
    expect((await createV2Post(makeNullReq("http://localhost:3000/api/multihopper/v2/transfers"))).status).toBe(400);
    expect((await routeTemplatesPost(makeNullReq("http://localhost:3000/api/multihopper/route-templates"))).status).toBe(400);
    expect(
      (
        await routeTemplatePatch(
          makeNullReq("http://localhost:3000/api/multihopper/route-templates/1", "PATCH"),
          { params: Promise.resolve({ id: "1" }) }
        )
      ).status
    ).toBe(400);
    expect(
      (
        await confirmBroadcastPost(
          makeNullReq("http://localhost:3000/api/multihopper/transfers/1/confirm-broadcast"),
          { params: Promise.resolve({ id: "1" }) }
        )
      ).status
    ).toBe(400);

    // Non-HTTPS webhook URL must be rejected with 400 when an API key is supplied
    const httpWhReq = new NextRequest("http://localhost:3000/api/multihopper/webhooks", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-mh-session-key": "mh_test_dummy",
      },
      body: JSON.stringify({ url: "http://insecure.example.com/hook" }),
    });
    expect((await registerWebhookPost(httpWhReq)).status).toBe(400);
  });
});
