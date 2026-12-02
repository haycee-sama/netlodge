/**
 * API-3 Condition 3 — WEBHOOK reliability evidence (scenarios 1, 2, 8).
 * ===========================================================================
 * Evidence-backed tests for the Paystack webhook's financial-safety
 * guarantees. All via mocks + SYNTHETIC fixtures. No real payments, bookings,
 * or financial DB mutations.
 *
 *   1. Duplicate webhook delivery → idempotent (no second process_verified_payment).
 *   2. Provider success + local persistence failure → no invented success; no auto-retry.
 *   8. Recovery without duplicate financial effects (already-success no-op;
 *      cancelled-booking late-success guard).
 *
 * The mock captures the RPC call sequence so assertions prove exact-once
 * financial transitions.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SYNTHETIC_PAYSTACK_SECRET = "synthetic-paystack-secret-for-unit-tests-only";

interface WebhookState {
  signatureValid: boolean;
  insertError: { code: string } | null;
  insertData: { id: string } | null;
  attempt: any | null;
  verifyResult: { success: boolean; data?: any; error?: string };
  processPaymentError: any | null;
  rpcCalls: { name: string; args: any }[];
  processingResults: string[];
  auditInserts: any[];
}
const ws = vi.hoisted<WebhookState>(() => ({
  signatureValid: true,
  insertError: null,
  insertData: { id: "wh-evt-1" },
  attempt: null,
  verifyResult: { success: true, data: { status: "success", requested_amount: 50000, amount: 55000, currency: "NGN", reference: "ref-1", gateway_response: "Successful", paid_at: "x", channel: "card", fees: 500 } },
  processPaymentError: null,
  rpcCalls: [],
  processingResults: [],
  auditInserts: [],
}));

vi.mock("@/lib/paystack/server", () => ({
  verifyWebhookSignature: () => ws.signatureValid,
  verifyTransaction: () => Promise.resolve(ws.verifyResult),
}));

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    from: (table: string) => {
      const chain: any = {
        insert: (row?: any) => {
          if (table === "audit_logs" && row) ws.auditInserts.push(row);
          if (table === "webhook_events") {
            return { select: () => ({ single: () => Promise.resolve({ data: ws.insertData, error: ws.insertError }) }) };
          }
          return Promise.resolve({ data: [row], error: null });
        },
        update: (patch: any) => {
          // webhook_events.update(...).eq("event_type",...).eq("reference",...)
          // and .update(...).eq("id", webhookId) — support both single + double eq.
          // Push processing_result on the FIRST eq (both paths call ≥1 eq).
          const eq2 = () => Promise.resolve({ data: null, error: null });
          const eq1 = () => {
            if (patch?.processing_result) ws.processingResults.push(patch.processing_result);
            return { eq: eq2, then: (res: any) => eq2().then(res) };
          };
          return { eq: eq1 };
        },
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: ws.attempt, error: null }),
          }),
        }),
      };
      return chain;
    },
    rpc: (name: string, args: any) => {
      ws.rpcCalls.push({ name, args });
      if (name === "process_verified_payment") {
        return Promise.resolve({ data: null, error: ws.processPaymentError });
      }
      return Promise.resolve({ data: null, error: null });
    },
  }),
}));

vi.mock("@/lib/notifications/notify", () => ({ notify: vi.fn(async () => {}) }));

import { POST } from "@/app/api/webhooks/paystack/route";

function webhookReq(event: string, reference: string, extra: any = {}): Request {
  const payload = { event, data: { reference, ...extra } };
  return new Request("http://localhost/api/webhooks/paystack", {
    method: "POST",
    headers: { "content-type": "application/json", "x-paystack-signature": "synthetic-sig" },
    body: JSON.stringify(payload),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  process.env.PAYSTACK_SECRET_KEY = SYNTHETIC_PAYSTACK_SECRET;
  ws.signatureValid = true;
  ws.insertError = null;
  ws.insertData = { id: "wh-evt-1" };
  ws.attempt = { id: "att-1", booking_id: "bk-1", status: "pending_payment", amount_kobo: 50000, currency: "NGN", student_id: "stu-1", bookings: { id: "bk-1", status: "pending_payment", reference: "BK-1" } };
  ws.verifyResult = { success: true, data: { status: "success", requested_amount: 50000, amount: 55000, currency: "NGN", reference: "ref-1", gateway_response: "Successful", paid_at: "x", channel: "card", fees: 500 } };
  ws.processPaymentError = null;
  ws.rpcCalls = [];
  ws.processingResults = [];
  ws.auditInserts = [];
});

describe("C3.1 duplicate webhook delivery is idempotent", () => {
  it("a second delivery of the same (event, reference) is 'duplicate' and does NOT call process_verified_payment", async () => {
    const res1 = await POST(webhookReq("charge.success", "ref-dup-1"));
    expect(res1.status).toBe(200);
    expect(ws.rpcCalls.filter((c) => c.name === "process_verified_payment").length).toBe(1);

    // Second delivery → insert returns 23505 (unique violation) → duplicate.
    ws.insertError = { code: "23505" };
    ws.rpcCalls = [];
    const res2 = await POST(webhookReq("charge.success", "ref-dup-1"));
    expect(res2.status).toBe(200);
    expect((await res2.json()).status).toBe("duplicate");
    // CRITICAL: no second financial state transition.
    expect(ws.rpcCalls.filter((c) => c.name === "process_verified_payment").length).toBe(0);
  });
});

describe("C3.2 provider success + local persistence failure → no invented success", () => {
  it("when process_verified_payment RPC errors, the webhook records 'error' (not success)", async () => {
    ws.processPaymentError = { code: "40001", message: "serialization failure" };
    const res = await POST(webhookReq("charge.success", "ref-fail-1"));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("error");
    expect(ws.processingResults).toContain("error");
    expect(ws.rpcCalls.filter((c) => c.name === "process_verified_payment").length).toBe(1);
  });

  it("does NOT auto-retry the non-idempotent financial RPC on a local failure", async () => {
    ws.processPaymentError = { code: "XX" };
    await POST(webhookReq("charge.success", "ref-fail-2"));
    expect(ws.rpcCalls.filter((c) => c.name === "process_verified_payment").length).toBe(1);
  });

  it("flags the failed payment for manual review via a critical audit event", async () => {
    ws.processPaymentError = { code: "XX", message: "boom" };
    await POST(webhookReq("charge.success", "ref-fail-3"));
    const paymentFailed = ws.auditInserts.find((a) => a.action === "payment.failed");
    expect(paymentFailed).toBeDefined();
    expect(paymentFailed.severity).toBe("critical");
  });
});

describe("C3.8 recovery without duplicate financial effects", () => {
  it("a webhook for an attempt already 'success' is a no-op (no second process_verified_payment)", async () => {
    ws.attempt = { id: "att-done", booking_id: "bk-done", status: "success", amount_kobo: 50000, currency: "NGN", student_id: "stu-1", bookings: { id: "bk-done", status: "confirmed", reference: "BK-DONE" } };
    const res = await POST(webhookReq("charge.success", "ref-done-1"));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("ok");
    expect(ws.rpcCalls.filter((c) => c.name === "process_verified_payment").length).toBe(0);
  });

  it("a charge.success for an already-CANCELLED booking does NOT resurrect it", async () => {
    ws.attempt = { id: "att-cancel", booking_id: "bk-cancel", status: "pending_payment", amount_kobo: 50000, currency: "NGN", student_id: "stu-1", bookings: { id: "bk-cancel", status: "cancelled", reference: "BK-CANCEL" } };
    const res = await POST(webhookReq("charge.success", "ref-cancel-1"));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("late_success_after_cancellation");
    expect(ws.rpcCalls.filter((c) => c.name === "process_verified_payment").length).toBe(0);
    expect(ws.processingResults).toContain("late_success_after_cancellation");
    // A critical audit event flags it for manual refund.
    const late = ws.auditInserts.find((a) => a.action === "payment.late_success_after_cancellation");
    expect(late).toBeDefined();
    expect(late.severity).toBe("critical");
  });

  it("provider-verification failure records 'verification_failed' (no process_verified_payment)", async () => {
    ws.verifyResult = { success: false, error: "synthetic provider down" };
    const res = await POST(webhookReq("charge.success", "ref-vf-1"));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("verification_failed");
    expect(ws.rpcCalls.filter((c) => c.name === "process_verified_payment").length).toBe(0);
  });
});
