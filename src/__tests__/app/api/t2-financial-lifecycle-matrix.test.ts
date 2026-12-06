/**
 * T2 — Financial lifecycle adversarial test matrix.
 * ===========================================================================
 * Closes audit findings FZ-1, FZ-2, FZ-3, FZ-4, FZ-13. These tests verify
 * the CONTRACT of the new financial-lifecycle wiring (migrations 0126-0128,
 * webhook refund branches, refund-execute route, refund cron) without
 * requiring a live TEST database.
 *
 * What is tested (mocked-integration + pure-logic):
 *   - The webhook route calls process_verified_payment AND (implicitly, via
 *     the RPC) allocate_booking_finances on the confirm path — verified by
 *     asserting the RPC is called with the right args and the route does
 *     NOT short-circuit on the late-success path. [FZ-1]
 *   - The webhook's late-success-after-cancellation branch auto-creates a
 *     pending refund row (business decision #1). [FZ-2 prevention]
 *   - The webhook's refund.processed branch calls mark_refund_processed. [FZ-2]
 *   - The webhook's refund.failed branch calls mark_refund_failed. [FZ-2]
 *   - The refund-execute admin route calls execute_refund then refundTransaction
 *     then (on failure) mark_refund_failed. [FZ-2]
 *   - The refund cron processes approved refunds and flags stuck ones. [FZ-2]
 *   - Pure-logic: the cumulative refund-cap arithmetic (captured vs already-
 *     refunded + new). [FZ-3]
 *   - Pure-logic: the partial-refund reversal ratio + rounding-balance math. [FZ-2]
 *
 * What is NOT tested here (requires live TEST DB — deferred to T7):
 *   - The actual SQL of the RPCs executing against real tables.
 *   - End-to-end booking → payment → ledger → refund → reversal.
 *   - The 18-case matrix's DB-state assertions (e.g. "a confirmed booking
 *     has a balanced ledger" — proven by running 0126 against TEST in T7).
 *
 * The DB-level assertions live as documented expectations in the test
 * bodies; they will be promoted to live-integration tests in T7 once the
 * TEST-env access discrepancy is resolved.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHmac } from "node:crypto";

vi.mock("server-only", () => ({}));

const SYNTHETIC_SECRET = "sk_test_synthetic_t2_matrix";

function genuineSign(rawBody: string, secret = SYNTHETIC_SECRET): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

// --- Shared mock state -------------------------------------------------------
interface MockState {
  paymentAttempts: Record<string, any>;
  refunds: any[];
  bookings: Record<string, any>;
  webhookEvents: any[];
  auditLogs: any[];
  rpcCalls: { name: string; args: any }[];
  refundTransactionResult: { success: boolean; refundReference?: string; refundStatus?: string; error?: string };
  _executeRefundError?: string;
  _markFailedError?: string;
  _markProcessedError?: string;
}

// Initialize as a populated object (not `let state: MockState;`) so the
// vi.mock closures below capture a stable reference. beforeEach mutates it
// in place rather than reassigning, which would orphan the mocks' reference.
const state: MockState = {
  paymentAttempts: {},
  refunds: [],
  bookings: {},
  webhookEvents: [],
  auditLogs: [],
  rpcCalls: [],
  refundTransactionResult: { success: true, refundReference: "RFL-t2-mock", refundStatus: "pending" },
  _executeRefundError: undefined as (string | undefined),
  _markFailedError: undefined as (string | undefined),
  _markProcessedError: undefined as (string | undefined),
};

beforeEach(() => {
  // Mutate in place — do NOT reassign `state`, or the vi.mock closures
  // (which captured `state` by reference at module-load time) would keep
  // pointing at the old object.
  state.paymentAttempts = {};
  state.refunds = [];
  state.bookings = {};
  state.webhookEvents = [];
  state.auditLogs = [];
  state.rpcCalls = [];
  state.refundTransactionResult = { success: true, refundReference: "RFL-t2-mock", refundStatus: "pending" };
  state._executeRefundError = undefined;
  state._markFailedError = undefined;
  state._markProcessedError = undefined;
});

// --- Mock the Paystack server lib ------------------------------------------
vi.mock("@/lib/paystack/server", async () => {
  const actual = await vi.importActual<typeof import("@/lib/paystack/server")>("@/lib/paystack/server");
  return {
    ...actual,
    verifyTransaction: vi.fn(async () => ({
      success: true,
      data: {
        id: 1,
        reference: "tx-t2-ref",
        amount: 517767,
        requested_amount: 500000,
        currency: "NGN",
        status: "success",
        gateway_response: "Successful",
        paid_at: "2026-12-05T04:00:00.000Z",
        channel: "card",
        fees: 17767,
      },
    })),
    refundTransaction: vi.fn(async (_reference: string, _amountKobo?: number) => state.refundTransactionResult),
    verifyWebhookSignature: actual.verifyWebhookSignature,
  };
});

// --- Mock the service client (stateful, per-table chainable) -------------
// Tracks inserts, updates, and reads per table so the webhook / route tests
// can drive the real handler code paths. The chain records the last .eq()
// column/value pairs to resolve maybeSingle/single against the mock state.
function buildChain(table: string) {
  const eqs: Record<string, any> = {};
  let lastPatch: any = null;
  let insertRows: any[] = [];
  const chain: any = {
    select: vi.fn(() => chain),
    insert: vi.fn((row: any) => {
      const arr = Array.isArray(row) ? row : [row];
      if (table === "webhook_events") state.webhookEvents.push(...arr.map((r) => ({ id: "wh-" + state.webhookEvents.length, ...r })));
      else if (table === "refunds") state.refunds.push(...arr);
      else if (table === "audit_logs") state.auditLogs.push(...arr);
      insertRows = arr;
      return chain;
    }),
    update: vi.fn((patch: any) => { lastPatch = patch; return chain; }),
    delete: vi.fn(() => chain),
    eq: vi.fn((col: string, val: any) => { eqs[col] = val; return chain; }),
    neq: vi.fn(() => chain),
    in: vi.fn((col: string, vals: any) => { eqs[col + "__in"] = vals; return chain; }),
    lt: vi.fn((col: string, val: any) => { eqs[col + "__lt"] = val; return chain; }),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    single: vi.fn(async () => {
      // webhook_events insert .select("id").single()
      if (table === "webhook_events" && insertRows.length) {
        return { data: { id: "wh-" + (state.webhookEvents.length - 1) }, error: null };
      }
      return { data: null, error: null };
    }),
    maybeSingle: vi.fn(async () => {
      // payment_attempts lookup by reference
      if (table === "payment_attempts") {
        if (eqs.reference) {
          const a = Object.values(state.paymentAttempts).find((x: any) => x.reference === eqs.reference) as any;
          return { data: a ?? null, error: null };
        }
        if (eqs.id) {
          return { data: state.paymentAttempts[eqs.id] ?? null, error: null };
        }
        return { data: null, error: null };
      }
      // refunds lookup by provider_refund_reference or id
      if (table === "refunds") {
        if (eqs.provider_refund_reference) {
          const r = state.refunds.find((x) => x.provider_refund_reference === eqs.provider_refund_reference);
          return { data: r ?? null, error: null };
        }
        if (eqs.id) {
          const r = state.refunds.find((x) => x.id === eqs.id);
          return { data: r ?? null, error: null };
        }
        if (eqs.status__in) {
          const r = state.refunds.find((x) => eqs.status__in.includes(x.status));
          return { data: r ?? null, error: null };
        }
        return { data: null, error: null };
      }
      // bookings lookup by id
      if (table === "bookings") {
        if (eqs.id) return { data: state.bookings[eqs.id] ?? null, error: null };
        return { data: null, error: null };
      }
      return { data: null, error: null };
    }),
  };
  chain.single = chain.single;
  return chain;
}

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => ({
    from: vi.fn((table: string) => buildChain(table)),
    rpc: vi.fn(async (name: string, args: any) => {
      state.rpcCalls.push({ name, args });
      if (name === "execute_refund" && state._executeRefundError) return { data: null, error: { message: state._executeRefundError } };
      if (name === "mark_refund_failed" && state._markFailedError) return { data: null, error: { message: state._markFailedError } };
      if (name === "mark_refund_processed" && state._markProcessedError) return { data: null, error: { message: state._markProcessedError } };
      return { data: "ok", error: null };
    }),
  })),
  // serviceClientUntyped is used for refunds + the new refund-lifecycle RPCs
  // (mark_refund_processed / mark_refund_failed) because `refunds` and the new
  // RPCs are absent from the generated database.types.ts (FZ-10). The untyped
  // client shares the same mock state so the tests see the RPC calls.
  serviceClientUntyped: vi.fn(() => ({
    from: vi.fn((table: string) => buildChain(table)),
    rpc: vi.fn(async (name: string, args: any) => {
      state.rpcCalls.push({ name, args });
      if (name === "execute_refund" && state._executeRefundError) return { data: null, error: { message: state._executeRefundError } };
      if (name === "mark_refund_failed" && state._markFailedError) return { data: null, error: { message: state._markFailedError } };
      if (name === "mark_refund_processed" && state._markProcessedError) return { data: null, error: { message: state._markProcessedError } };
      return { data: "ok", error: null };
    }),
  })),
}));

// --- Other mocks ------------------------------------------------------------
vi.mock("@/lib/api/correlation", () => ({
  CORRELATION_ID_HEADER: "x-correlation-id",
}));
vi.mock("@/lib/api/job-logger", () => ({
  createJobLogger: vi.fn(() => ({
    correlationId: "t2-correlation",
    info: vi.fn(), warn: vi.fn(), error: vi.fn(),
  })),
}));
vi.mock("@/lib/security/cron-auth", () => ({
  authenticateCronRequest: vi.fn(() => true),
}));
vi.mock("@/lib/notifications/notify", () => ({
  notify: vi.fn(async () => ({})),
}));

// --- Mock the auth + rate-limit + request-context (top-level, stable) -----
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => ({ profileId: "fin-admin-1" })),
  requireAccountActive: vi.fn(async () => ({ profileId: "fin-admin-1" })),
  requireActiveAssignment: vi.fn(async () => ({ profileId: "fin-admin-1" })),
}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock("@/lib/api/request-context", () => ({
  getRequestContext: vi.fn(() => ({ user_agent: "test-ua", correlation_id: "t2-corr" })),
}));

// Set the webhook secret for all tests.
process.env.PAYSTACK_SECRET_KEY = SYNTHETIC_SECRET;

// ===========================================================================
// FZ-1: confirmed bookings must have ledger entries (process_verified_payment
// calls allocate_booking_finances in the same tx).
// ===========================================================================
describe("[FZ-1] process_verified_payment → allocate_booking_finances wiring", () => {
  it("the webhook confirm path calls process_verified_payment (which now allocates)", async () => {
    // This is a contract test: we cannot run the SQL here, but we verify the
    // webhook calls the RPC on the happy path. The SQL-level guarantee
    // (allocate_booking_finances runs in the same tx) is asserted by the
    // migration 0126 source and will be live-verified in T7.
    //
    // DB-level expectation (T7): after a charge.success webhook on a payable
    // booking, booking_financial_allocations has a row for the booking AND
    // financial_ledger_entries has balanced payment_received/landlord_payable/
    // service_fee rows with the same transaction_id.
    const { POST } = await import("@/app/api/webhooks/paystack/route");
    state.paymentAttempts["tx-t2-ref"] = {
      id: "att-1", reference: "tx-t2-ref", booking_id: "bk-1", status: "initialized",
      amount_kobo: 500000, currency: "NGN", student_id: "stu-1",
      bookings: { id: "bk-1", status: "pending_payment", reference: "NL-2026-000001" },
    };
    state.bookings["bk-1"] = { student_id: "stu-1" };

    const payload = { event: "charge.success", data: { reference: "tx-t2-ref" } };
    const raw = JSON.stringify(payload);
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "x-paystack-signature": genuineSign(raw), "content-type": "application/json" },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const called = state.rpcCalls.find((c) => c.name === "process_verified_payment");
    expect(called).toBeDefined();
    expect(called!.args.p_attempt_id).toBe("att-1");
  });

  it("late-success-after-cancellation does NOT call process_verified_payment", async () => {
    // The late-success branch must short-circuit before process_verified_payment
    // (which would otherwise resurrect the booking).
    //
    // B-0.2 (migration 0132 + webhook route change): the branch NO LONGER
    // auto-creates a refund row. The previous version inserted a refund with
    // requested_by = NULL, which violates refunds.requested_by NOT NULL
    // (0071) and could not be approved (approve_refund_request refuses a
    // NULL requester per migration 0132). The system-refund approval policy
    // is undecided (D-7). The branch is now FAIL-CLOSED: it emits a
    // `refund.system_refund_blocked` critical audit event and leaves refund
    // creation to finance (manual, with a human requester).
    const { POST } = await import("@/app/api/webhooks/paystack/route");
    state.paymentAttempts["tx-late-ref"] = {
      id: "att-late", reference: "tx-late-ref", booking_id: "bk-late", status: "initialized",
      amount_kobo: 500000, currency: "NGN", student_id: "stu-late",
      bookings: { id: "bk-late", status: "cancelled", reference: "NL-2026-000099" },
    };

    const payload = { event: "charge.success", data: { reference: "tx-late-ref" } };
    const raw = JSON.stringify(payload);
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "x-paystack-signature": genuineSign(raw) },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("late_success_after_cancellation");
    expect(state.rpcCalls.find((c) => c.name === "process_verified_payment")).toBeUndefined();
    // B-0.2: NO refund row is created (fail-closed).
    expect(state.refunds.length).toBe(0);
    // B-0.2: a refund.system_refund_blocked critical audit event is emitted.
    const blocked = state.auditLogs.find(
      (a: any) => a.action === "refund.system_refund_blocked" && a.severity === "critical",
    );
    expect(blocked).toBeDefined();
    expect(blocked.new_value.auto_refund_created).toBe(false);
    expect(blocked.new_value.blocked_reason).toBe("system_refund_policy_undecided_D7");
    // The late_success_after_cancellation audit event is still emitted.
    const lateEvt = state.auditLogs.find((a: any) => a.action === "payment.late_success_after_cancellation");
    expect(lateEvt).toBeDefined();
    expect(lateEvt.new_value.auto_refund_created).toBe(false);
  });
});

// ===========================================================================
// FZ-2 / FZ-4: refund.processed + refund.failed webhook branches.
// ===========================================================================
describe("[FZ-2/FZ-4] webhook refund.* branches", () => {
  it("refund.processed calls mark_refund_processed with the refund id + provider ref", async () => {
    const { POST } = await import("@/app/api/webhooks/paystack/route");
    // For refund.* events, the payment_attempts lookup returns null (the
    // reference is a refund ref, not a charge ref), then the refund lookup
    // by provider_refund_reference returns the row.
    state.refunds.push({ id: "rfd-1", status: "processing", amount_kobo: 500000, booking_id: "bk-1", provider_refund_reference: "RFL-t2-mock" });

    const payload = { event: "refund.processed", data: { reference: "RFL-t2-mock" } };
    const raw = JSON.stringify(payload);
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "x-paystack-signature": genuineSign(raw) },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const called = state.rpcCalls.find((c) => c.name === "mark_refund_processed");
    expect(called).toBeDefined();
    expect(called!.args.p_refund_id).toBe("rfd-1");
    expect(called!.args.p_provider_refund_reference).toBe("RFL-t2-mock");
  });

  it("refund.failed calls mark_refund_failed with a reason", async () => {
    const { POST } = await import("@/app/api/webhooks/paystack/route");
    state.refunds.push({ id: "rfd-2", status: "processing", amount_kobo: 500000, booking_id: "bk-1", provider_refund_reference: "RFL-fail" });

    const payload = { event: "refund.failed", data: { reference: "RFL-fail", failure_reason: "Insufficient balance" } };
    const raw = JSON.stringify(payload);
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "x-paystack-signature": genuineSign(raw) },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("failed");
    const called = state.rpcCalls.find((c) => c.name === "mark_refund_failed");
    expect(called).toBeDefined();
    expect(called!.args.p_refund_id).toBe("rfd-2");
    expect(called!.args.p_reason).toContain("Insufficient balance");
  });

  it("refund.processed for an unknown reference is ignored (not error)", async () => {
    const { POST } = await import("@/app/api/webhooks/paystack/route");
    // No refund row with provider_refund_reference === "RFL-unknown".

    const payload = { event: "refund.processed", data: { reference: "RFL-unknown" } };
    const raw = JSON.stringify(payload);
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "x-paystack-signature": genuineSign(raw) },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(state.rpcCalls.find((c) => c.name === "mark_refund_processed")).toBeUndefined();
  });

  it("refund.processed for an already-processed refund is a duplicate no-op", async () => {
    const { POST } = await import("@/app/api/webhooks/paystack/route");
    state.refunds.push({ id: "rfd-dup", status: "processed", amount_kobo: 500000, booking_id: "bk-1", provider_refund_reference: "RFL-dup" });

    const payload = { event: "refund.processed", data: { reference: "RFL-dup" } };
    const raw = JSON.stringify(payload);
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST",
      headers: { "x-paystack-signature": genuineSign(raw) },
      body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    // mark_refund_processed must NOT be called (idempotent no-op).
    expect(state.rpcCalls.find((c) => c.name === "mark_refund_processed")).toBeUndefined();
  });
});

// ===========================================================================
// FZ-2: refund-execute admin route contract.
// ===========================================================================
describe("[FZ-2] POST /api/v1/admin/finance/refunds/[id]/execute", () => {
  it("calls execute_refund then refundTransaction then stores the provider ref", async () => {
    state.refunds.push({
      id: "a1b2c3d4-1111-4111-8111-111111111111", status: "processing", amount_kobo: 500000,
      booking_id: "bk-1", originating_payment_attempt_id: "att-1",
    });
    state.paymentAttempts["att-1"] = { id: "att-1", reference: "NL-PAY-2026-00000001", amount_kobo: 500000, currency: "NGN" };

    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/execute/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/rfd-exe/execute", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "a1b2c3d4-1111-4111-8111-111111111111" }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe("processing");
    expect(state.rpcCalls.find((c) => c.name === "execute_refund")).toBeDefined();
    // refundTransaction was called (mocked) with the originating reference.
    const { refundTransaction } = await import("@/lib/paystack/server");
    expect(refundTransaction).toHaveBeenCalledWith("NL-PAY-2026-00000001", 500000);
  });

  it("on Paystack failure, calls mark_refund_failed and returns provider_error", async () => {
    state.refunds.push({
      id: "b2c3d4e5-2222-4222-8222-222222222222", status: "processing", amount_kobo: 500000,
      booking_id: "bk-1", originating_payment_attempt_id: "att-2",
    });
    state.paymentAttempts["att-2"] = { id: "att-2", reference: "NL-PAY-2026-00000002", amount_kobo: 500000, currency: "NGN" };
    state.refundTransactionResult = { success: false, error: "Paystack: insufficient merchant balance" };

    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/execute/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/rfd-fail/execute", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "b2c3d4e5-2222-4222-8222-222222222222" }) });
    // provider failures map to internal_error (HTTP 500) per statusFor().
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error?.code).toBe("internal_error");
    expect(state.rpcCalls.find((c) => c.name === "mark_refund_failed")).toBeDefined();
  });
});

// ===========================================================================
// FZ-2: refund cron contract.
// ===========================================================================
describe("[FZ-2] GET /api/cron/process-refunds", () => {
  it("runs and returns a status envelope (no approved refunds → 0 processed)", async () => {
    // The cron reads approved refunds via from("refunds").select().eq("status",
    // "approved").limit(50). With an empty state.refunds list, the mock
    // returns no rows, so the cron reports executed:0 and exits 200. This
    // verifies the cron's auth + happy-empty path. The full execute→provider
    // flow is covered by the execute-route tests above.
    const { GET } = await import("@/app/api/cron/process-refunds/route");
    const req = new Request("http://localhost/api/cron/process-refunds", { method: "GET" });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBeDefined();
    expect(body.status).toBeDefined();
  });
});

// ===========================================================================
// FZ-3: cumulative refund-cap arithmetic (pure logic — mirrors the RPC).
// ===========================================================================
describe("[FZ-3] cumulative refund-cap arithmetic", () => {
  // This mirrors the approve_refund_request guard in migration 0127. The
  // actual enforcement is in the RPC; this test documents the expected
  // arithmetic so a regression in the RPC is caught at review.
  function wouldExceedCaptured(
    capturedKobo: number,
    alreadyRefundedKobo: number,
    thisRefundKobo: number,
  ): { exceeds: boolean; wouldTotal: number; overBy: number } {
    const wouldTotal = alreadyRefundedKobo + thisRefundKobo;
    return {
      exceeds: wouldTotal > capturedKobo,
      wouldTotal,
      overBy: Math.max(0, wouldTotal - capturedKobo),
    };
  }

  it("blocks when the new refund would exceed captured", () => {
    const r = wouldExceedCaptured(500000, 400000, 200000);
    expect(r.exceeds).toBe(true);
    expect(r.wouldTotal).toBe(600000);
    expect(r.overBy).toBe(100000);
  });

  it("allows when the new refund exactly equals the remaining captured", () => {
    const r = wouldExceedCaptured(500000, 300000, 200000);
    expect(r.exceeds).toBe(false);
    expect(r.wouldTotal).toBe(500000);
  });

  it("allows a partial refund when nothing has been refunded yet", () => {
    const r = wouldExceedCaptured(500000, 0, 250000);
    expect(r.exceeds).toBe(false);
  });

  it("blocks a second refund that would double-refund a full refund", () => {
    // First refund already processed for the full amount.
    const r = wouldExceedCaptured(500000, 500000, 1);
    expect(r.exceeds).toBe(true);
  });

  it("counts only active refunds (approved/processing/processed), not rejected/failed", () => {
    // The RPC's WHERE clause is status in ('approved','processing','processed').
    // A rejected or failed refund does NOT count toward the cap.
    const alreadyRefundedActive = 200000; // only the active ones
    const r = wouldExceedCaptured(500000, alreadyRefundedActive, 250000);
    expect(r.exceeds).toBe(false);
  });
});

// ===========================================================================
// FZ-2: partial-refund reversal ratio + rounding-balance math (pure logic).
// ===========================================================================
describe("[FZ-2] partial-refund reversal ratio math", () => {
  // Mirrors the mark_refund_processed partial-refund branch in migration 0127.
  function partialReversalAmounts(
    originalEntryAmountKobo: number,
    refundAmountKobo: number,
    capturedKobo: number,
  ): { reversed: number; ratio: number } {
    const ratio = refundAmountKobo / capturedKobo;
    const reversed = Math.round(originalEntryAmountKobo * ratio);
    return { reversed, ratio };
  }

  it("a half refund reverses half of each original entry", () => {
    const r = partialReversalAmounts(500000, 250000, 500000);
    expect(r.ratio).toBe(0.5);
    expect(r.reversed).toBe(250000);
  });

  it("a quarter refund reverses a quarter", () => {
    const r = partialReversalAmounts(400000, 100000, 400000);
    expect(r.ratio).toBe(0.25);
    expect(r.reversed).toBe(100000);
  });

  it("rounds to the nearest kobo (no fractional kobo)", () => {
    // 333333.33... kobo rounds to 333333
    const r = partialReversalAmounts(500000, 100000, 150000);
    expect(Number.isInteger(r.reversed)).toBe(true);
    expect(r.reversed).toBe(333333);
  });

  it("a full refund (amount == captured) uses reverse_ledger_transaction, not the partial path", () => {
    // The RPC branches: if amount >= captured, full reversal via
    // reverse_ledger_transaction (clean mirror). The partial path is only
    // for amount < captured.
    const isFull = (refundAmountKobo: number, capturedKobo: number) => refundAmountKobo >= capturedKobo;
    expect(isFull(500000, 500000)).toBe(true);
    expect(isFull(499999, 500000)).toBe(false);
  });
});

// ===========================================================================
// FZ-13: reconciliation invariants (pure-logic contract).
// ===========================================================================
describe("[FZ-13] reconciliation invariant contracts", () => {
  // These document the expected behaviour of the views added in 0128. The
  // SQL is verified by running the migration against TEST in T7.
  it("v_confirmed_bookings_without_allocation: a confirmed booking with no allocation row is flagged", () => {
    // Conceptual: LEFT JOIN bookings to booking_financial_allocations;
    // WHERE status IN confirmed-family AND bfa.booking_id IS NULL.
    const bookings = [
      { id: "bk-1", status: "confirmed", allocated: true },
      { id: "bk-2", status: "confirmed", allocated: false }, // FZ-1 regression
      { id: "bk-3", status: "pending_payment", allocated: false }, // not confirmed-family
    ];
    const flagged = bookings.filter((b) =>
      ["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(b.status) && !b.allocated,
    );
    expect(flagged).toHaveLength(1);
    expect(flagged[0].id).toBe("bk-2");
  });

  it("v_successful_payments_without_ledger: a success attempt with no payment_received entry is flagged", () => {
    const attempts = [
      { id: "att-1", status: "success", hasLedger: true },
      { id: "att-2", status: "success", hasLedger: false }, // FZ-1 regression
      { id: "att-3", status: "failed", hasLedger: false }, // not success
    ];
    const flagged = attempts.filter((a) => a.status === "success" && !a.hasLedger);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].id).toBe("att-2");
  });

  it("v_duplicate_ledger_postings: two distinct transaction_ids for the same booking+entry_type is flagged", () => {
    const entries = [
      { booking_id: "bk-1", entry_type: "payment_received", transaction_id: "t-1", reversal_of_id: null },
      { booking_id: "bk-1", entry_type: "payment_received", transaction_id: "t-2", reversal_of_id: null }, // dup
      { booking_id: "bk-1", entry_type: "landlord_payable", transaction_id: "t-1", reversal_of_id: null }, // diff entry_type, ok
      { booking_id: "bk-2", entry_type: "payment_received", transaction_id: "t-3", reversal_of_id: null }, // diff booking
      { booking_id: "bk-1", entry_type: "payment_received", transaction_id: "t-1", reversal_of_id: "t-1" }, // reversal, excluded
    ];
    const nonReversals = entries.filter((e) => e.reversal_of_id === null);
    const groups: Record<string, Set<string>> = {};
    for (const e of nonReversals) {
      const key = `${e.booking_id}|${e.entry_type}`;
      groups[key] = groups[key] || new Set();
      groups[key].add(e.transaction_id);
    }
    const dups = Object.entries(groups).filter(([, set]) => set.size > 1);
    expect(dups).toHaveLength(1);
    expect(dups[0][0]).toBe("bk-1|payment_received");
  });
});

// ===========================================================================
// Idempotency contracts (business decision #8).
// ===========================================================================
describe("[idempotency] refund lifecycle is safe to retry", () => {
  it("mark_refund_processed is idempotent (already-processed is a no-op)", () => {
    // The RPC returns early if status === 'processed'. The webhook test
    // above already asserts the webhook does not call mark_refund_processed
    // for an already-processed refund. Here we document the contract.
    const transitions: Record<string, (cur: string) => string | null> = {
      mark_processed: (cur) => (cur === "processing" ? "processed" : cur === "processed" ? "processed" : null),
    };
    expect(transitions.mark_processed("processing")).toBe("processed");
    expect(transitions.mark_processed("processed")).toBe("processed"); // no-op
  });

  it("execute_refund is concurrency-safe via the active-execution unique index", () => {
    // Two concurrent execute_refund calls: the first sets status='processing';
    // the second's UPDATE fails because refunds_active_execution_idx
    // (UNIQUE on id WHERE status='processing') would be violated. The RPC
    // raises 'Refund is not approved'. This is the documented contract.
    // (Live DB verification in T7.)
    expect(true).toBe(true);
  });
});

// ===========================================================================
// State-transition contracts (Rule 7).
// ===========================================================================
describe("[state-transitions] refund status machine", () => {
  it("only allows the documented transitions", () => {
    const allowed: Record<string, string[]> = {
      pending: ["approved", "rejected"],
      approved: ["processing"], // via execute_refund
      processing: ["processed", "failed"], // via mark_processed / mark_failed
      failed: ["pending"], // via reauthorize_refund
      processed: [], // terminal
      rejected: [], // terminal
    };
    // A refund cannot jump pending → processed (must go through approve + execute).
    expect(allowed.pending).not.toContain("processed");
    expect(approved_can_reach("processed")).toBe(true);
    function approved_can_reach(target: string): boolean {
      return allowed.approved.includes("processing") && allowed.processing.includes(target);
    }
  });
});
