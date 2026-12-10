import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { POST } from "@/app/api/webhooks/paystack/route";
import { serviceClient } from "@/lib/api/service-client";

const mocks = vi.hoisted(() => ({ serviceClient: vi.fn() }));

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: mocks.serviceClient,
}));

function signature(body: string, secret = "sk_test_webhook_route_test_secret"): string {
  return createHmac("sha512", secret).update(body).digest("hex");
}

function request(body: string, signatureValue?: string): Request {
  return new Request("http://localhost/api/webhooks/paystack", {
    method: "POST",
    headers: signatureValue ? { "x-paystack-signature": signatureValue } : {},
    body,
  });
}

describe("Paystack webhook ingress guard", () => {
  beforeEach(() => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_webhook_route_test_secret");
    vi.clearAllMocks();
    mocks.serviceClient.mockImplementation(() => {
      throw new Error("service client must not be created for rejected/ignored events");
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed when the configured key is live", async () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "test-ref" } });
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_not_allowed");
    const response = await POST(request(body, signature(body, "sk_live_not_allowed")));
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ status: "error" });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("fails closed when the TEST secret is missing", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    const response = await POST(request("{}"));
    expect(response.status).toBe(500);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("returns 401 when the signature header is missing", async () => {
    const response = await POST(request("{}"));
    expect(response.status).toBe(401);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("returns 401 for an invalid signature", async () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "test-ref" } });
    const response = await POST(request(body, "0".repeat(128)));
    expect(response.status).toBe(401);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("rejects oversized bodies before any database access", async () => {
    const body = "x".repeat(256 * 1024 + 1);
    const response = await POST(request(body, signature(body)));
    expect(response.status).toBe(413);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("acknowledges a signed but unsupported event without claiming it", async () => {
    const body = JSON.stringify({ event: "transfer.success", data: { reference: "test-ref" } });
    const response = await POST(request(body, signature(body)));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ignored", reason: "unsupported event" });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("binds a signed refund.processed event to its payment and approved refund", async () => {
    const eqPromise = () => ({
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve),
    });
    const makeLookup = (data: unknown) => {
      const q: any = {
        select: vi.fn(() => q),
        eq: vi.fn(() => q),
        maybeSingle: vi.fn(async () => ({ data, error: null })),
        update: vi.fn(() => q),
      };
      q.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve);
      return q;
    };

    const paymentQuery = makeLookup({ id: "payment-attempt-1", reference: "NL-PAY-2026-00000001" });
    const refundQuery = makeLookup({ id: "refund-1", amount_kobo: 50000, currency: "NGN" });
    const webhookQuery = makeLookup(null);
    const svc = {
      rpc: vi.fn(async (name: string) => {
        if (name === "claim_paystack_webhook") {
          return { data: [{ event_id: "webhook-1", claimed: true }], error: null };
        }
        if (name === "record_paystack_refund_webhook") return { data: "refund-1", error: null };
        return { data: null, error: null };
      }),
      from: vi.fn((table: string) => {
        if (table === "payment_attempts") return paymentQuery;
        if (table === "refunds") return refundQuery;
        if (table === "webhook_events") return webhookQuery;
        throw new Error(`unexpected table: ${table}`);
      }),
    };
    mocks.serviceClient.mockReturnValue(svc);

    const body = JSON.stringify({
      event: "refund.processed",
      data: {
        id: 12345,
        refund_reference: "RF-12345",
        transaction_reference: "NL-PAY-2026-00000001",
        amount: "50000",
        currency: "NGN",
        status: "processed",
      },
    });
    const response = await POST(request(body, signature(body)));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "refund_processed" });
    expect(svc.rpc).toHaveBeenCalledWith("record_paystack_refund_webhook", expect.objectContaining({
      p_refund_id: "refund-1",
      p_provider_status: "processed",
      p_amount_kobo: 50000,
      p_currency: "NGN",
    }));
    expect(serviceClient).toHaveBeenCalledTimes(1);
  });
});
