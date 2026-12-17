import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { POST } from "@/app/api/webhooks/paystack/route";
import { serviceClient } from "@/lib/api/service-client";
import * as paystack from "@/lib/paystack/server";

const mocks = vi.hoisted(() => ({ serviceClient: vi.fn() }));

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: mocks.serviceClient,
}));
vi.mock("@/lib/notifications/notify", () => ({ notify: vi.fn() }));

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
    vi.restoreAllMocks();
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

  it("accepts the modern Paystack-Signature header with its dedicated TEST signing secret", async () => {
    const body = JSON.stringify({ event: "subscription.create", data: { reference: "test-ref" } });
    const signingSecret = "whsec_test_signing_secret";
    const timestamp = Math.floor(Date.now() / 1000);
    const digest = createHmac("sha512", signingSecret).update(`${timestamp}.${body}`).digest("hex");
    vi.stubEnv("PAYSTACK_WEBHOOK_SECRET", signingSecret);
    const modernRequest = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "paystack-signature": `t=${timestamp},v1=whk_test_current:${digest}` },
      body,
    });
    const response = await POST(modernRequest);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ignored", reason: "unsupported event" });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("accepts the legacy signature when Paystack sends both headers but no dashboard signing secret is configured", async () => {
    const body = JSON.stringify({ event: "subscription.create", data: { reference: "test-ref" } });
    vi.stubEnv("PAYSTACK_WEBHOOK_SECRET", "");
    const modernRequest = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: {
        "paystack-signature": "t=1760270400,v1=whk_test_key:".concat("a".repeat(128)),
        "x-paystack-signature": signature(body),
      },
      body,
    });
    const response = await POST(modernRequest);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ignored", reason: "unsupported event" });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("falls back to a valid legacy HMAC when a configured modern signature does not validate", async () => {
    const body = JSON.stringify({ event: "subscription.create", data: { reference: "test-ref" } });
    vi.stubEnv("PAYSTACK_WEBHOOK_SECRET", "whsec_stale_or_misconfigured");
    const modernAndLegacyRequest = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: {
        "paystack-signature": "t=1760270400,v1=whk_test_current:".concat("a".repeat(128)),
        "x-paystack-signature": signature(body),
      },
      body,
    });
    const response = await POST(modernAndLegacyRequest);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ignored", reason: "unsupported event" });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("fails closed when only the modern header is present but no dashboard signing secret is configured", async () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "test-ref" } });
    vi.stubEnv("PAYSTACK_WEBHOOK_SECRET", "");
    const modernRequest = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "paystack-signature": "t=1760270400,v1=whk_test_key:".concat("a".repeat(128)) },
      body,
    });
    const response = await POST(modernRequest);
    expect(response.status).toBe(500);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("acknowledges a signed but unsupported event without claiming it", async () => {
    const body = JSON.stringify({ event: "customeridentification.success", data: { reference: "test-ref" } });
    const response = await POST(request(body, signature(body)));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ignored", reason: "unsupported event" });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("verifies a signed charge.success before invoking the settlement RPC", async () => {
    const reference = "NL-PAY-2026-00000002";
    vi.spyOn(paystack, "verifyTransaction").mockResolvedValue({
      success: true,
      data: {
        id: 98765,
        reference,
        amount: 51500,
        requested_amount: 50000,
        currency: "NGN",
        status: "success",
        gateway_response: "Approved",
        paid_at: "2026-12-10T12:00:00.000Z",
        created_at: "2026-12-10T11:59:00.000Z",
        channel: "card",
        fees: 1500,
        customer: { email: "student@example.test" },
      },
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
    const attemptQuery = makeLookup({
      id: "attempt-1",
      booking_id: "booking-1",
      status: "pending",
      amount_kobo: 50000,
      currency: "NGN",
      student_id: "student-1",
      bookings: { id: "booking-1", status: "pending_payment", reference: "NL-BOOK-1" },
    });
    const webhookQuery = makeLookup(null);
    const bookingQuery = makeLookup({ student_id: "student-1" });
    const svc = {
      rpc: vi.fn(async (name: string) => {
        if (name === "claim_paystack_webhook") return { data: [{ event_id: "webhook-2", claimed: true }], error: null };
        if (name === "process_verified_payment") return { data: "booking-1", error: null };
        return { data: null, error: null };
      }),
      from: vi.fn((table: string) => {
        if (table === "payment_attempts") return attemptQuery;
        if (table === "webhook_events") return webhookQuery;
        if (table === "bookings") return bookingQuery;
        throw new Error(`unexpected table: ${table}`);
      }),
    };
    mocks.serviceClient.mockReturnValue(svc);

    const body = JSON.stringify({ event: "charge.success", data: { reference } });
    const response = await POST(request(body, signature(body)));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
    expect(paystack.verifyTransaction).toHaveBeenCalledWith(reference);
    expect(svc.rpc).toHaveBeenCalledWith("process_verified_payment", expect.objectContaining({
      p_attempt_id: "attempt-1",
      p_provider_data: expect.objectContaining({
        amount: 50000,
        total_charged: 51500,
        currency: "NGN",
        reference,
        status: "success",
      }),
    }));
  });

  it("records a verified success after cancellation as a late payment, not a booking confirmation", async () => {
    const reference = "NL-PAY-2026-00000003";
    vi.spyOn(paystack, "verifyTransaction").mockResolvedValue({
      success: true,
      data: {
        id: 98766,
        reference,
        amount: 51500,
        requested_amount: 50000,
        currency: "NGN",
        status: "success",
        gateway_response: "Approved",
        paid_at: "2026-12-10T12:00:00.000Z",
        created_at: "2026-12-10T11:59:00.000Z",
        channel: "card",
        fees: 1500,
        customer: { email: "student@example.test" },
      },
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
    const attemptQuery = makeLookup({
      id: "attempt-2",
      booking_id: "booking-2",
      status: "pending",
      amount_kobo: 50000,
      currency: "NGN",
      student_id: "student-1",
      bookings: { id: "booking-2", status: "cancelled", reference: "NL-BOOK-2" },
    });
    const webhookQuery = makeLookup(null);
    const svc = {
      rpc: vi.fn(async (name: string) => {
        if (name === "claim_paystack_webhook") return { data: [{ event_id: "webhook-3", claimed: true }], error: null };
        if (name === "process_verified_payment") return { data: "booking-2", error: null };
        return { data: null, error: null };
      }),
      from: vi.fn((table: string) => {
        if (table === "payment_attempts") return attemptQuery;
        if (table === "webhook_events") return webhookQuery;
        throw new Error(`unexpected table: ${table}`);
      }),
    };
    mocks.serviceClient.mockReturnValue(svc);

    const body = JSON.stringify({ event: "charge.success", data: { reference } });
    const response = await POST(request(body, signature(body)));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "late_success_after_cancellation" });
    expect(svc.rpc).toHaveBeenCalledWith("process_verified_payment", expect.objectContaining({
      p_attempt_id: "attempt-2",
    }));
  });

  it("binds a signed refund.processed event to its payment and approved refund", async () => {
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
        refund_reference: "NLREF-0123456789abcdef0123456789abcdef",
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
      p_provider_refund_reference: "NLREF-0123456789abcdef0123456789abcdef",
      p_amount_kobo: 50000,
      p_currency: "NGN",
    }));
    expect(serviceClient).toHaveBeenCalledTimes(1);
  });
});
