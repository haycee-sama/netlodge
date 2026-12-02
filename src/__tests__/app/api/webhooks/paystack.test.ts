/**
 * API-3 acceptance remediation — Paystack webhook coverage.
 * ===========================================================================
 * Meaningfully covers POST /api/webhooks/paystack for the signature/auth
 * boundary, idempotency, and the early-exit contracts. No real Paystack,
 * no real database. The Paystack server helpers and the Supabase service
 * client are mocked. PAYSTACK_SECRET_KEY is a SYNTHETIC value.
 *
 * These tests deliberately stop before the process_verified_payment RPC
 * branch (which would require a full booking/payment fixture and a live
 * Paystack verifyTransaction call). The full charge.success confirmation
 * flow remains covered by the 33 blocked live-integration tests; this file
 * covers the webhook's entry-level security + idempotency contracts that
 * CAN be safely tested with mocks.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SYNTHETIC_PAYSTACK_SECRET = "synthetic-paystack-secret-for-unit-tests-only";

// Per-test state for the paystack server mock + service client.
interface WebhookTestState {
  signatureValid: boolean;
  svcInsertError: { code: string } | null;
  svcInsertData: { id: string } | null;
  isDuplicate: boolean;
}
const testState = vi.hoisted<WebhookTestState>(() => ({
  signatureValid: true,
  svcInsertError: null,
  svcInsertData: { id: "wh-1" },
  // duplicate-detection: when true, the insert returns 23505.
  isDuplicate: false,
}));

vi.mock("@/lib/paystack/server", () => ({
  verifyWebhookSignature: () => testState.signatureValid,
  verifyTransaction: vi.fn(),
}));

// Service client mock: only the webhook_events insert + update + payment_attempts
// read are exercised by the tested branches.
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    from: (_table: string) => ({
      insert: () => ({
        select: () => ({
          single: () =>
            Promise.resolve({
              data: testState.svcInsertData,
              error: testState.svcInsertError,
            }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
      select: () => ({
        eq: () => ({
          // payment_attempts lookup — not reached in tested branches, but
          // provide a safe default.
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          single: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
    }),
    rpc: () => Promise.resolve({ data: null, error: null }),
  }),
}));

import { POST } from "@/app/api/webhooks/paystack/route";

function signedRequest(body: unknown, signature = "valid-synthetic-signature"): Request {
  const raw = JSON.stringify(body);
  return new Request("http://localhost/api/webhooks/paystack", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-paystack-signature": signature,
    },
    body: raw,
  });
}

beforeEach(() => {
  testState.signatureValid = true;
  testState.svcInsertError = null;
  testState.svcInsertData = { id: "wh-1" };
  testState.isDuplicate = false;
  process.env.PAYSTACK_SECRET_KEY = SYNTHETIC_PAYSTACK_SECRET;
});

afterEach(() => {
  delete process.env.PAYSTACK_SECRET_KEY;
});

describe("Paystack webhook — signature + early-exit contracts", () => {
  it("returns 200 ignored when no signature header is present", async () => {
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      body: JSON.stringify({ event: "charge.success" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ignored");
    expect(body.reason).toBe("no signature");
  });

  it("returns 500 when PAYSTACK_SECRET_KEY is unset (server misconfigured)", async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    const res = await POST(signedRequest({ event: "charge.success" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.reason).toBe("server misconfigured");
  });

  it("returns 200 ignored when the signature is invalid", async () => {
    testState.signatureValid = false;
    const res = await POST(signedRequest({ event: "charge.success" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ignored");
    expect(body.reason).toBe("invalid signature");
  });

  it("returns 200 ignored when the body is not valid JSON", async () => {
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-paystack-signature": "valid-synthetic-signature",
      },
      body: "not-json{",
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ignored");
    expect(body.reason).toBe("invalid JSON");
  });

  it("returns 200 ignored when event or reference is missing", async () => {
    const res = await POST(signedRequest({ event: "", data: {} }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reason).toBe("missing fields");
  });
});

describe("Paystack webhook — idempotency (duplicate delivery)", () => {
  it("returns 200 duplicate when the (event_type, reference) row already exists (23505)", async () => {
    testState.svcInsertError = { code: "23505" };
    testState.svcInsertData = null;
    const res = await POST(
      signedRequest({
        event: "charge.success",
        data: { reference: "tx-ref-dup" },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("duplicate");
  });
});
