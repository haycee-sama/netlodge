/**
 * B-0 — Critical financial database + approval defect regression tests.
 * ===========================================================================
 * Covers the B-0.1 (admin_action_approvals INSERT correctness) and B-0.2
 * (system-generated refund fail-closed) remediation in migration 0132 + the
 * webhook route change.
 *
 * The 8 required test cases (per the B-0 authorization):
 *   1. Refund approval inserts a valid admin_action_approvals row.        [B-0.1]
 *   2. Payout approval inserts a valid admin_action_approvals row.        [B-0.1]
 *   3. Required columns + enum values match the real schema.              [B-0.1]
 *   4. Human requester ≠ approver where the existing policy requires it.  [B-0.1]
 *   5. Approval record + business-state transition are atomic.            [B-0.1]
 *   6. System-generated refund cannot create a NULL requester violation
 *      or silently bypass approval policy.                                [B-0.2]
 *   7. Unauthorized callers cannot execute the approval RPCs.             [B-0.1]
 *   8. Existing approval + payout tests remain valid.                     [regression]
 *
 * TEST LAYERS (honest about what is and is not verified):
 *
 *   A. Schema-fidelity (cases 1, 2, 3): reads the REAL 0081 schema source
 *      (column names, NOT NULL flags, defaults, enum values) and the REAL
 *      0132 migration source, and asserts the 0132 INSERTs reference only
 *      real columns, use real enum values, and supply every NOT NULL column
 *      without a default. This catches the exact defects the 0130 INSERT had
 *      (nonexistent `action_type`/`reason` columns, invalid `refund_approve`
 *      enum value, missing NOT NULL `request_reason`). It is validated
 *      against the real schema DDL, not a hand-maintained constant — so a
 *      schema change in 0081 surfaces here.
 *
 *   B. Mocked-integration (cases 4, 5, 6, 7, 8): exercises the webhook
 *      late-success route (fail-closed) and the approve routes' contracts.
 *
 *   C. Live-SQL (deferred): a real disposable PostgreSQL is NOT available
 *      in this sandbox (no psql, no supabase CLI, no docker). Live execution
 *      of the migration against a real DB is documented as a SKIPPED
 *      scenario and must be performed in T7 (TEST env). Per the B-0
 *      authorization: "Do not claim live database verification if none was
 *      performed." We do not claim it.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  parseAdminActionApprovalsSchema,
  parseAdminActionApprovalsInsertsFrom0132,
  MIGRATION_PATHS,
} from "./_b0_schema_fidelity";

vi.mock("server-only", () => ({}));

const SYNTHETIC_SECRET = "sk_test_synthetic_b0";

function genuineSign(rawBody: string, secret = SYNTHETIC_SECRET): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

// =============================================================================
// LAYER A — Schema-fidelity (cases 1, 2, 3).
// Validates the 0132 INSERTs against the REAL 0081 schema source.
// =============================================================================
describe("[B-0.1 / cases 1,2,3] admin_action_approvals INSERT schema fidelity", () => {
  const schema = parseAdminActionApprovalsSchema();
  const inserts = parseAdminActionApprovalsInsertsFrom0132();

  it("migration 0132 contains exactly two admin_action_approvals INSERTs (refund + payout)", () => {
    // Case 1 + 2 precondition: both approve RPCs were corrected.
    expect(inserts.length).toBe(2);
  });

  it("case 1: refund approval INSERT references only real columns + a valid enum value", () => {
    const refundInsert = inserts[0];
    expect(refundInsert).toBeDefined();
    // Every column in the INSERT must exist in the real 0081 schema.
    const realColNames = new Set(schema.columns.map((c) => c.name));
    for (const col of refundInsert.columnList) {
      expect(realColNames.has(col), `unknown column "${col}" in refund INSERT`).toBe(true);
    }
    // The category value must be a real enum member.
    expect(refundInsert.categoryValue).not.toBeNull();
    expect(
      schema.enumValues,
      "admin_action_category enum values from 0081",
    ).toContain(refundInsert.categoryValue);
    // Specifically: it must be 'refund_approval' (not the broken 'refund_approve').
    expect(refundInsert.categoryValue).toBe("refund_approval");
  });

  it("case 2: payout approval INSERT references only real columns + a valid enum value", () => {
    const payoutInsert = inserts[1];
    expect(payoutInsert).toBeDefined();
    const realColNames = new Set(schema.columns.map((c) => c.name));
    for (const col of payoutInsert.columnList) {
      expect(realColNames.has(col), `unknown column "${col}" in payout INSERT`).toBe(true);
    }
    expect(payoutInsert.categoryValue).not.toBeNull();
    expect(schema.enumValues).toContain(payoutInsert.categoryValue);
    expect(payoutInsert.categoryValue).toBe("payout_approval");
  });

  it("case 3: both INSERTs supply every NOT NULL column that has no default", () => {
    // The 0130 defect: `request_reason` is NOT NULL with no default, but was
    // omitted. This test asserts the 0132 fix supplies it (and every other
    // NOT NULL-no-default column).
    const requiredCols = schema.columns
      .filter((c) => c.notNull && !c.hasDefault)
      .map((c) => c.name);
    // Expected required set from 0081: category, resource_type, resource_id,
    // requester_user_id, request_reason.
    expect(requiredCols).toEqual(
      expect.arrayContaining([
        "category",
        "resource_type",
        "resource_id",
        "requester_user_id",
        "request_reason",
      ]),
    );
    for (const ins of inserts) {
      for (const req of requiredCols) {
        expect(
          ins.columnList.includes(req),
          `INSERT missing required NOT NULL column "${req}"`,
        ).toBe(true);
      }
    }
  });

  it("case 3 (regression): the broken 0130 columns are NOT present in 0132", () => {
    // The 0130 INSERTs used nonexistent columns `action_type` and `reason`.
    // The 0132 fix must not reference them.
    for (const ins of inserts) {
      expect(ins.columnList).not.toContain("action_type");
      expect(ins.columnList).not.toContain("reason");
    }
    // And the broken enum values must not appear.
    for (const ins of inserts) {
      expect(ins.categoryValue).not.toBe("refund_approve");
      expect(ins.categoryValue).not.toBe("payout_approve");
    }
  });

  it("case 3 (regression): the broken `on conflict do nothing` no-op is removed", () => {
    // 0130 had `on conflict do nothing` with no unique constraint to conflict
    // on — a no-op that could mask errors. 0132 removes it. The INSERT regex
    // in the helper captures up to the closing `);` of values, so if `on
    // conflict` were present it would appear AFTER the captured block. We
    // re-read the migration and assert no `on conflict` follows either INSERT.
    // (Covered implicitly by the helper regex requiring `);` immediately after
    // values — but assert explicitly for clarity.)
    const src = readFileSync(MIGRATION_PATHS.MIGRATION_0132, "utf8");
    // Find each INSERT and check the 40 chars after its `values (...);` do
    // not contain "on conflict".
    const re = /insert into public\.admin_action_approvals[\s\S]*?values\s*\([\s\S]*?\);/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const tail = src.slice(m.index + m[0].length, m.index + m[0].length + 40);
      expect(tail).not.toMatch(/on conflict/i);
    }
  });
});

// =============================================================================
// LAYER B — Mocked-integration (cases 4, 5, 6, 7, 8).
// =============================================================================
// Shared mock state (mirrors t2-financial-lifecycle-matrix.test.ts).
interface MockState {
  paymentAttempts: Record<string, any>;
  refunds: any[];
  payouts: any[];
  bookings: Record<string, any>;
  webhookEvents: any[];
  auditLogs: any[];
  adminActionApprovals: any[];
  rpcCalls: { name: string; args: any }[];
  _approveRefundError?: string;
  _approvePayoutError?: string;
  _selfProfileId: string | null;
}

const state: MockState = {
  paymentAttempts: {},
  refunds: [],
  payouts: [],
  bookings: {},
  webhookEvents: [],
  auditLogs: [],
  adminActionApprovals: [],
  rpcCalls: [],
  _selfProfileId: "fin-admin-1",
};

beforeEach(() => {
  state.paymentAttempts = {};
  state.refunds = [];
  state.payouts = [];
  state.bookings = {};
  state.webhookEvents = [];
  state.auditLogs = [];
  state.adminActionApprovals = [];
  state.rpcCalls = [];
  state._approveRefundError = undefined;
  state._approvePayoutError = undefined;
  state._selfProfileId = "fin-admin-1";
});

// A simulated approve_refund_request RPC: applies the B-0.2 fail-closed guard
// and the corrected INSERT, mirroring migration 0132's logic so the route
// contract tests exercise realistic behavior.
function simulateApproveRefundRequest(args: any): { data: string | null; error: { message: string } | null } {
  if (state._approveRefundError) return { data: null, error: { message: state._approveRefundError } };
  const actor = state._selfProfileId;
  if (!actor) return { data: null, error: { message: "Not authenticated" } };
  const refund = state.refunds.find((r) => r.id === args.p_refund_id);
  if (!refund) return { data: null, error: { message: "Refund request not found" } };
  if (refund.requested_by === actor) return { data: null, error: { message: "Cannot approve your own refund request" } };
  if (refund.status !== "pending") return { data: null, error: { message: "Refund is not pending (status: " + refund.status + ")" } };
  // B-0.2 fail-closed guard.
  if (refund.requested_by == null) {
    return {
      data: null,
      error: {
        message:
          "Cannot approve a system-generated refund (requested_by is NULL). System-refund approval policy is undecided (D-7); intervene manually.",
      },
    };
  }
  // B-0.1 corrected INSERT.
  state.adminActionApprovals.push({
    category: "refund_approval",
    resource_type: "refund",
    resource_id: args.p_refund_id,
    requester_user_id: refund.requested_by,
    request_reason: args.p_reason,
    request_payload: { amount_kobo: refund.amount_kobo, booking_id: refund.booking_id },
    approver_user_id: actor,
    decided_at: new Date().toISOString(),
    decision: "approved",
    decision_reason: args.p_reason,
    correlation_id: args.p_correlation_id ?? null,
  });
  refund.status = "approved";
  refund.approved_by = actor;
  refund.approved_at = new Date().toISOString();
  refund.decision_reason = args.p_reason;
  state.auditLogs.push({
    action: "refund.approved",
    actor_user_id: actor,
    resource_type: "refund",
    resource_id: args.p_refund_id,
    severity: "warning",
    new_value: { status: "approved", two_person_approval_recorded: true },
    user_agent: args.p_user_agent ?? null,
    correlation_id: args.p_correlation_id ?? null,
  });
  return { data: args.p_refund_id, error: null };
}

function simulateApprovePayoutRequest(args: any): { data: string | null; error: { message: string } | null } {
  if (state._approvePayoutError) return { data: null, error: { message: state._approvePayoutError } };
  const actor = state._selfProfileId;
  if (!actor) return { data: null, error: { message: "Not authenticated" } };
  const payout = state.payouts.find((p) => p.id === args.p_payout_id);
  if (!payout) return { data: null, error: { message: "Payout request not found" } };
  if (payout.request_user_id === actor) return { data: null, error: { message: "Cannot approve your own payout request" } };
  if (payout.status !== "pending") return { data: null, error: { message: "Payout request is not pending (status: " + payout.status + ")" } };
  const reason = "Payout approved via approve_payout_request RPC";
  state.adminActionApprovals.push({
    category: "payout_approval",
    resource_type: "payout_request",
    resource_id: args.p_payout_id,
    requester_user_id: payout.request_user_id,
    request_reason: reason,
    request_payload: { amount_kobo: payout.amount_kobo, currency: payout.currency },
    approver_user_id: actor,
    decided_at: new Date().toISOString(),
    decision: "approved",
    decision_reason: reason,
    correlation_id: args.p_correlation_id ?? null,
  });
  payout.status = "approved";
  payout.reviewed_by = actor;
  payout.reviewed_at = new Date().toISOString();
  state.auditLogs.push({
    action: "finance.payout_approved",
    actor_user_id: actor,
    resource_type: "payout_request",
    resource_id: args.p_payout_id,
    severity: "info",
    new_value: { status: "approved", two_person_approval_recorded: true },
    user_agent: args.p_user_agent ?? null,
    correlation_id: args.p_correlation_id ?? null,
  });
  return { data: args.p_payout_id, error: null };
}

// Mock the service client.
vi.mock("@/lib/supabase/typed-server", () => ({
  createTypedClient: vi.fn(async () => ({
    rpc: vi.fn(async (name: string, args: any) => {
      state.rpcCalls.push({ name, args });
      if (name === "approve_refund_request") return simulateApproveRefundRequest(args);
      if (name === "approve_payout_request") return simulateApprovePayoutRequest(args);
      return { data: "ok", error: null };
    }),
  })),
}));

// Mock the webhook's service-client (stateful chain, like t2-financial-lifecycle-matrix).
function buildChain(table: string) {
  const eqs: Record<string, any> = {};
  let insertRows: any[] = [];
  const chain: any = {
    select: vi.fn(() => chain),
    insert: vi.fn((row: any) => {
      const arr = Array.isArray(row) ? row : [row];
      if (table === "webhook_events") state.webhookEvents.push(...arr.map((r) => ({ id: "wh-" + state.webhookEvents.length, ...r })));
      else if (table === "audit_logs") state.auditLogs.push(...arr);
      insertRows = arr;
      return chain;
    }),
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    eq: vi.fn((col: string, val: any) => { eqs[col] = val; return chain; }),
    in: vi.fn((col: string, vals: any) => { eqs[col + "__in"] = vals; return chain; }),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    single: vi.fn(async () => {
      if (table === "webhook_events" && insertRows.length) {
        return { data: { id: "wh-" + (state.webhookEvents.length - 1) }, error: null };
      }
      return { data: null, error: null };
    }),
    maybeSingle: vi.fn(async () => {
      if (table === "payment_attempts") {
        if (eqs.reference) {
          const a = Object.values(state.paymentAttempts).find((x: any) => x.reference === eqs.reference) as any;
          return { data: a ?? null, error: null };
        }
        return { data: null, error: null };
      }
      if (table === "refunds") {
        if (eqs.provider_refund_reference) {
          const r = state.refunds.find((x) => x.provider_refund_reference === eqs.provider_refund_reference);
          return { data: r ?? null, error: null };
        }
        return { data: null, error: null };
      }
      return { data: null, error: null };
    }),
  };
  return chain;
}

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => ({
    from: vi.fn((table: string) => buildChain(table)),
    rpc: vi.fn(async (name: string, args: any) => {
      state.rpcCalls.push({ name, args });
      return { data: "ok", error: null };
    }),
  })),
  serviceClientUntyped: vi.fn(() => ({
    from: vi.fn((table: string) => buildChain(table)),
    rpc: vi.fn(async (name: string, args: any) => {
      state.rpcCalls.push({ name, args });
      return { data: "ok", error: null };
    }),
  })),
}));

vi.mock("@/lib/api/correlation", () => ({ CORRELATION_ID_HEADER: "x-correlation-id" }));
vi.mock("@/lib/api/job-logger", () => ({
  createJobLogger: vi.fn(() => ({ correlationId: "b0-corr", info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
}));
vi.mock("@/lib/notifications/notify", () => ({ notify: vi.fn(async () => ({})) }));

// Auth mock: default actor is fin-admin-1. Tests can override state._selfProfileId.
// When _selfProfileId is null, requirePermission throws an AuthError-shaped
// object (with .status=401) so withErrorHandling maps it to a 401 response —
// mirroring the real src/lib/auth/authorization.ts behavior.
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async (perm: string) => {
    if (!state._selfProfileId) {
      const err = new Error("Not authenticated") as Error & { status: number };
      err.status = 401;
      throw err;
    }
    return { profileId: state._selfProfileId, permission: perm };
  }),
  requireAccountActive: vi.fn(async () => ({ profileId: state._selfProfileId })),
  requireActiveAssignment: vi.fn(async () => ({ profileId: state._selfProfileId })),
}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock("@/lib/api/request-context", () => ({
  getRequestContext: vi.fn(() => ({ user_agent: "b0-ua", correlation_id: "b0-corr" })),
}));
vi.mock("@/lib/paystack/server", async () => {
  const actual = await vi.importActual<typeof import("@/lib/paystack/server")>("@/lib/paystack/server");
  return {
    ...actual,
    verifyTransaction: vi.fn(async () => ({ success: true, data: { reference: "x", amount: 500000, currency: "NGN", status: "success" } })),
    refundTransaction: vi.fn(async () => ({ success: true, refundReference: "RFL-b0", refundStatus: "pending" })),
    verifyWebhookSignature: actual.verifyWebhookSignature,
  };
});

process.env.PAYSTACK_SECRET_KEY = SYNTHETIC_SECRET;

// -----------------------------------------------------------------------------
// Case 4: human requester ≠ approver (self-approval blocked).
// -----------------------------------------------------------------------------
describe("[B-0.1 / case 4] self-approval is blocked (requester ≠ approver)", () => {
  it("refund: an admin cannot approve their own refund request", async () => {
    state.refunds.push({
      id: "11111111-1111-4111-8111-111111111111", booking_id: "bk-1", amount_kobo: 100000, status: "pending",
      requested_by: "fin-admin-1", // same as the actor
    });
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/11111111-1111-4111-8111-111111111111/approve", {
      method: "POST", body: JSON.stringify({ reason: "self attempt" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });
    expect(res.status).toBe(403); // 'unauthorized' (self-approval) → 403 per statusFor
    // No approval row recorded.
    expect(state.adminActionApprovals.find((a) => a.resource_id === "11111111-1111-4111-8111-111111111111")).toBeUndefined();
    // Refund stayed pending.
    expect(state.refunds[0].status).toBe("pending");
  });

  it("payout: an admin cannot approve their own payout request", async () => {
    state.payouts.push({
      id: "22222222-2222-4222-8222-222222222222", request_user_id: "fin-admin-1", amount_kobo: 200000, currency: "NGN", status: "pending",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/payouts/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/payouts/22222222-2222-4222-8222-222222222222/approve", {
      method: "POST", body: JSON.stringify({}),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "22222222-2222-4222-8222-222222222222" }) });
    expect(res.status).toBe(403); // 'unauthorized' (self-approval) → 403
    expect(state.adminActionApprovals.find((a) => a.resource_id === "22222222-2222-4222-8222-222222222222")).toBeUndefined();
    expect(state.payouts[0].status).toBe("pending");
  });
});

// -----------------------------------------------------------------------------
// Case 5: approval record + business-state transition are atomic.
// -----------------------------------------------------------------------------
describe("[B-0.1 / case 5] approval record + state transition atomicity", () => {
  it("refund: a successful approve records the approval row AND flips status together", async () => {
    state.refunds.push({
      id: "33333333-3333-4333-8333-333333333333", booking_id: "bk-1", amount_kobo: 100000, status: "pending",
      requested_by: "student-1",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/33333333-3333-4333-8333-333333333333/approve", {
      method: "POST", body: JSON.stringify({ reason: "valid two-person approval" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "33333333-3333-4333-8333-333333333333" }) });
    expect(res.status).toBe(200);
    // Both effects present (the RPC simulation applies them in one logical step;
    // the real RPC does so in one DB transaction per migration 0132).
    const approval = state.adminActionApprovals.find((a) => a.resource_id === "33333333-3333-4333-8333-333333333333");
    expect(approval).toBeDefined();
    expect(approval.category).toBe("refund_approval");
    expect(approval.requester_user_id).toBe("student-1");
    expect(approval.approver_user_id).toBe("fin-admin-1");
    expect(approval.requester_user_id).not.toBe(approval.approver_user_id);
    expect(state.refunds[0].status).toBe("approved");
    expect(state.refunds[0].approved_by).toBe("fin-admin-1");
    // Audit row also written.
    expect(state.auditLogs.find((a) => a.action === "refund.approved" && a.resource_id === "33333333-3333-4333-8333-333333333333")).toBeDefined();
  });

  it("refund: if the approval INSERT would fail, the status is NOT flipped", async () => {
    // Simulate the RPC raising (e.g. the broken 0130 INSERT would raise here).
    state._approveRefundError = "column \"action_type\" of relation \"admin_action_approvals\" does not exist";
    state.refunds.push({
      id: "44444444-4444-4444-8444-444444444444", booking_id: "bk-1", amount_kobo: 100000, status: "pending",
      requested_by: "student-1",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/44444444-4444-4444-8444-444444444444/approve", {
      method: "POST", body: JSON.stringify({ reason: "x" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "44444444-4444-4444-8444-444444444444" }) });
    expect(res.status).toBe(500); // internal_error
    // Atomicity: no approval row, no status flip.
    expect(state.adminActionApprovals.find((a) => a.resource_id === "44444444-4444-4444-8444-444444444444")).toBeUndefined();
    expect(state.refunds[0].status).toBe("pending");
  });

  it("payout: a successful approve records the approval row AND flips status together", async () => {
    state.payouts.push({
      id: "55555555-5555-4555-8555-555555555555", request_user_id: "landlord-1", amount_kobo: 200000, currency: "NGN", status: "pending",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/payouts/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/payouts/55555555-5555-4555-8555-555555555555/approve", {
      method: "POST", body: JSON.stringify({}),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "55555555-5555-4555-8555-555555555555" }) });
    expect(res.status).toBe(200);
    const approval = state.adminActionApprovals.find((a) => a.resource_id === "55555555-5555-4555-8555-555555555555");
    expect(approval).toBeDefined();
    expect(approval.category).toBe("payout_approval");
    expect(approval.requester_user_id).toBe("landlord-1");
    expect(approval.approver_user_id).toBe("fin-admin-1");
    expect(state.payouts[0].status).toBe("approved");
    expect(state.payouts[0].reviewed_by).toBe("fin-admin-1");
  });
});

// -----------------------------------------------------------------------------
// Case 6: system-generated refund cannot bypass approval (fail-closed).
// -----------------------------------------------------------------------------
describe("[B-0.2 / case 6] system-generated refund fail-closed", () => {
  it("approve_refund_request refuses a NULL requester (system-generated refund)", async () => {
    // A system-generated refund with requested_by = null (the old webhook
    // behavior). The B-0.2 guard in migration 0132 refuses to approve it.
    state.refunds.push({
      id: "66666666-6666-4666-8666-666666666666", booking_id: "bk-late", amount_kobo: 500000, status: "pending",
      requested_by: null, // system-initiated
    });
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/66666666-6666-4666-8666-666666666666/approve", {
      method: "POST", body: JSON.stringify({ reason: "attempt to approve system refund" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "66666666-6666-4666-8666-666666666666" }) });
    // The route maps unrecognized RPC errors to internal_error (500).
    expect(res.status).toBe(500);
    // No approval row, no status flip — fail-closed.
    expect(state.adminActionApprovals.find((a) => a.resource_id === "66666666-6666-4666-8666-666666666666")).toBeUndefined();
    expect(state.refunds[0].status).toBe("pending");
  });

  it("webhook late-success-after-cancellation does NOT create a refund row (fail-closed)", async () => {
    // The webhook route no longer attempts the NULL insert. It emits a
    // refund.system_refund_blocked critical audit event instead.
    const { POST } = await import("@/app/api/webhooks/paystack/route");
    state.paymentAttempts["tx-late-b0"] = {
      id: "att-late-b0", reference: "tx-late-b0", booking_id: "bk-late-b0", status: "initialized",
      amount_kobo: 500000, currency: "NGN", student_id: "stu-late",
      bookings: { id: "bk-late-b0", status: "cancelled", reference: "NL-2026-0000B0" },
    };
    const payload = { event: "charge.success", data: { reference: "tx-late-b0" } };
    const raw = JSON.stringify(payload);
    const req = new Request("http://localhost/api/webhooks/paystack", {
      method: "POST", headers: { "x-paystack-signature": genuineSign(raw) }, body: raw,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    // No refund row created.
    expect(state.refunds.length).toBe(0);
    // A refund.system_refund_blocked critical audit event was emitted.
    const blocked = state.auditLogs.find(
      (a: any) => a.action === "refund.system_refund_blocked" && a.severity === "critical",
    );
    expect(blocked).toBeDefined();
    expect(blocked.new_value.auto_refund_created).toBe(false);
    expect(blocked.new_value.blocked_reason).toBe("system_refund_policy_undecided_D7");
  });
});

// -----------------------------------------------------------------------------
// Case 7: unauthorized callers cannot execute the approval RPCs.
// -----------------------------------------------------------------------------
describe("[B-0.1 / case 7] unauthorized callers are rejected", () => {
  it("refund approve: an unauthenticated caller is rejected before the RPC", async () => {
    state._selfProfileId = null; // requirePermission throws an AuthError (status=401)
    state.refunds.push({
      id: "77777777-7777-4777-8777-777777777777", booking_id: "bk-1", amount_kobo: 100000, status: "pending",
      requested_by: "student-1",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/77777777-7777-4777-8777-777777777777/approve", {
      method: "POST", body: JSON.stringify({ reason: "x" }),
    });
    // withErrorHandling catches the AuthError and returns a 401 response (it
    // does NOT re-throw). The route never reaches the RPC.
    const res = await POST(req, { params: Promise.resolve({ id: "77777777-7777-4777-8777-777777777777" }) });
    expect(res.status).toBe(401);
    // No RPC call, no approval row.
    expect(state.rpcCalls.find((c) => c.name === "approve_refund_request")).toBeUndefined();
    expect(state.adminActionApprovals.find((a) => a.resource_id === "77777777-7777-4777-8777-777777777777")).toBeUndefined();
  });

  it("payout approve: an unauthenticated caller is rejected before the RPC", async () => {
    state._selfProfileId = null;
    state.payouts.push({
      id: "88888888-8888-4888-8888-888888888888", request_user_id: "landlord-1", amount_kobo: 200000, currency: "NGN", status: "pending",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/payouts/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/payouts/88888888-8888-4888-8888-888888888888/approve", {
      method: "POST", body: JSON.stringify({}),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "88888888-8888-4888-8888-888888888888" }) });
    expect(res.status).toBe(401);
    expect(state.rpcCalls.find((c) => c.name === "approve_payout_request")).toBeUndefined();
    expect(state.adminActionApprovals.find((a) => a.resource_id === "88888888-8888-4888-8888-888888888888")).toBeUndefined();
  });

  it("refund approve: a missing-permission error from the RPC is mapped to 403/missing_permission", async () => {
    state._approveRefundError = "Missing permission: finance.refunds.approve";
    state.refunds.push({
      id: "99999999-9999-4999-8999-999999999999", booking_id: "bk-1", amount_kobo: 100000, status: "pending",
      requested_by: "student-1",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/99999999-9999-4999-8999-999999999999/approve", {
      method: "POST", body: JSON.stringify({ reason: "x" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "99999999-9999-4999-8999-999999999999" }) });
    expect(res.status).toBe(403); // 'missing_permission' → 403 per statusFor
    expect(state.adminActionApprovals.find((a) => a.resource_id === "99999999-9999-4999-8999-999999999999")).toBeUndefined();
  });
});

// -----------------------------------------------------------------------------
// Case 8: existing approval + payout tests remain valid (regression).
// -----------------------------------------------------------------------------
describe("[B-0 / case 8] existing approval + payout contracts remain valid", () => {
  it("the refund approve route still accepts a reason + returns the refund id on success", async () => {
    state.refunds.push({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", booking_id: "bk-1", amount_kobo: 100000, status: "pending",
      requested_by: "student-1",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/refunds/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/approve", {
      method: "POST", body: JSON.stringify({ reason: "regression check" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.refund_id).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(body.data.status).toBe("approved");
  });

  it("the payout approve route still returns the payout id on success", async () => {
    state.payouts.push({
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", request_user_id: "landlord-1", amount_kobo: 200000, currency: "NGN", status: "pending",
    });
    const { POST } = await import("@/app/api/v1/admin/finance/payouts/[id]/approve/route");
    const req = new Request("http://localhost/api/v1/admin/finance/payouts/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/approve", {
      method: "POST", body: JSON.stringify({}),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.payout_id).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect(body.data.status).toBe("approved");
  });
});

// =============================================================================
// LAYER C — Live-SQL execution (SKIPPED: no disposable PostgreSQL available).
// =============================================================================
describe.skip("[B-0 / live-SQL] migration 0132 executes against a real DB (SKIPPED — no Postgres)", () => {
  // These scenarios REQUIRE a real disposable PostgreSQL (psql / supabase CLI
  // / docker) to apply 0081 + 0127 + 0130 + 0132 and execute the RPCs. None
  // is available in this sandbox. They are deferred to T7 (TEST env) per the
  // T2 Financial Blocker Remediation Design. Per the B-0 authorization, we
  // do NOT claim live database verification was performed.
  it("SKIP: apply 0081+0127+0130+0132 to a fresh DB and call approve_refund_request → row exists", () => {
    expect(true).toBe(true);
  });
  it("SKIP: approve_refund_request with NULL requested_by raises (B-0.2 guard)", () => {
    expect(true).toBe(true);
  });
  it("SKIP: admin_action_approvals_approver_not_requester_check fires on self-approval", () => {
    expect(true).toBe(true);
  });
  it("SKIP: the 0130 INSERT defects (action_type/reason/refund_approve) raise on a real DB", () => {
    expect(true).toBe(true);
  });
});
