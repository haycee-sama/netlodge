/**
 * API-2 Batch 3 — swallowed read errors + unchecked audit/persistence RPCs.
 * ===========================================================================
 * Batch 3 remediates the M-swallow cluster (DB/RPC errors mapped to
 * ok([])/ok({zeros})) and the M-audit cluster (required audit/persistence
 * writes whose errors are swallowed) per
 * docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md.
 *
 * Coverage principles (§6):
 *   - M-swallow: a successful query with zero rows still returns the correct
 *     empty success response; a query error returns a safe non-2xx error; no
 *     internal DB message leaks; correlationId + stable code preserved.
 *   - M-audit: a successful RPC/persistence result is handled correctly; a
 *     returned RPC error is not silently ignored; a failed audit write does
 *     not falsely claim success; non-idempotent business ops are not repeated.
 *
 * Tests assert the ACTUAL returned API response and the mocked query/RPC
 * arguments, not just that a helper was called. Positive controls prevent
 * tests from passing by rejecting all requests.
 *
 * No real database. Supabase client, auth, rate-limit, service-client mocked.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_PROFILE = { user: { id: "auth-user-1", email: "admin@test.netlodge" }, profileId: "profile-1" };
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => MOCK_PROFILE),
  requirePermissionAnyOf: vi.fn(async () => MOCK_PROFILE),
  requireAuth: vi.fn(async () => MOCK_PROFILE),
  requireAccountActive: vi.fn(async () => MOCK_PROFILE),
  requireActiveAssignment: vi.fn(async () => MOCK_PROFILE),
}));

// Typed + untyped Supabase clients.
let mockClient: { rpc: ReturnType<typeof vi.fn>; from: ReturnType<typeof vi.fn> };
let mockSvc: { storage: { listBuckets: ReturnType<typeof vi.fn> }; from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => mockClient) }));
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => mockSvc),
  serviceClientUntyped: vi.fn(() => mockSvc),
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })) }));

// Stub Paystack so M-A5 tests can reach the post-init writes.
vi.mock("@/lib/paystack/server", () => ({
  initializeTransaction: vi.fn(async () => ({ success: true, authorizationUrl: "https://paystack/xxx", reference: "ref-1" })),
}));

/** Build a chainable thenable whose terminal result is configurable per-call. */
function chain(terminal: () => Promise<{ data?: unknown; count?: number; error?: unknown }>) {
  const recorded: Record<string, unknown[]> = {};
  const c: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => terminal().then(resolve),
    catch: (_r: unknown, reject: (e: unknown) => void) => terminal().catch(reject),
  };
  for (const m of ["select", "insert", "update", "delete", "upsert", "eq", "neq", "in", "not", "is", "order", "range", "limit", "filter", "match", "single", "maybeSingle"]) {
    c[m] = vi.fn((...args: unknown[]) => { if (recorded[m]) (recorded[m] as unknown[]).push(args); else (recorded as Record<string, unknown[]>)[m] = [args]; return c; });
  }
  (c as unknown as { _recorded: typeof recorded })._recorded = recorded;
  return c;
}

beforeEach(() => {
  mockClient = {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(() => chain(async () => ({ data: [], count: 0, error: null }))),
  };
  mockSvc = {
    storage: { listBuckets: vi.fn(async () => ({ data: [], error: null })) },
    from: vi.fn(() => chain(async () => ({ data: [], count: 0, error: null }))),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  };
});

function jsonBody(r: Response) { return r.json() as Promise<{ data?: unknown; meta?: unknown; error: { code: string; message: string; correlationId: string; details?: unknown } }>; }

/** Configure a `.from(table)` chain to resolve with a specific terminal result. */
function setFromResult(client: { from: ReturnType<typeof vi.fn> }, matcher: (table: string) => boolean, result: { data?: unknown; count?: number; error?: unknown }) {
  client.from = vi.fn((t: string) => {
    const c = chain(async () => (matcher(t) ? result : { data: [], count: 0, error: null }));
    // preserve single/maybeSingle returning a row not an array
    c.single = vi.fn(() => chain(async () => ({ data: result.data, count: result.count, error: result.error }))) as unknown as typeof c.single;
    c.maybeSingle = vi.fn(() => chain(async () => ({ data: result.data, count: result.count, error: result.error }))) as unknown as typeof c.maybeSingle;
    return c;
  }) as typeof client.from;
}

/**
 * Configure `.from()` to return DIFFERENT terminal results per sequential call.
 * Each entry in `results` is used in order; the chain's `.single()`/`.maybeSingle()`
 * honor the same per-call result. Used for routes that do lookup → insert → update
 * phases where each phase needs a distinct mock result.
 */
function fromSeq(client: { from: ReturnType<typeof vi.fn> }, results: { data?: unknown; count?: number; error?: unknown }[]) {
  let call = 0;
  client.from = vi.fn(() => {
    const result = results[Math.min(call, results.length - 1)] ?? { data: null, count: 0, error: null };
    call++;
    const c = chain(async () => ({ data: result.data, count: result.count, error: result.error }));
    c.single = vi.fn(() => chain(async () => ({ data: result.data, count: result.count, error: result.error }))) as unknown as typeof c.single;
    c.maybeSingle = vi.fn(() => chain(async () => ({ data: result.data, count: result.count, error: result.error }))) as unknown as typeof c.maybeSingle;
    return c;
  }) as typeof client.from;
}

// ===========================================================================
// M-S1: student/notifications — DB error must NOT be reported as empty success
// ===========================================================================
describe("M-S1: GET /api/v1/student/notifications — swallow remediation", () => {
  it("a DB error returns 500 internal_error (not 200 with empty array)", async () => {
    const { GET } = await import("@/app/api/v1/student/notifications/route");
    setFromResult(mockClient, () => true, { data: null, count: 0, error: { code: "PGRST", message: "internal leak candidate" } });
    const r = await GET(new Request("http://localhost/api/v1/student/notifications") as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Lookup failed");
    // No internal DB message leaks to the client.
    expect(JSON.stringify(body)).not.toContain("PGRST");
    expect(JSON.stringify(body)).not.toContain("internal leak candidate");
    // correlationId present.
    expect(body.error.correlationId).toBeTruthy();
  });
  it("a successful query with zero rows still returns 200 with empty array + total 0", async () => {
    const { GET } = await import("@/app/api/v1/student/notifications/route");
    setFromResult(mockClient, () => true, { data: [], count: 0, error: null });
    const r = await GET(new Request("http://localhost/api/v1/student/notifications") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual([]);
    expect(body.meta).toMatchObject({ pagination: { total: 0 }, unread_count: 0 });
  });
});

// ===========================================================================
// M-S3: referrer/finance/overview — false zero balance must NOT be reported
// ===========================================================================
describe("M-S3: GET /api/v1/referrer/finance/overview — false-zero prevention", () => {
  it("an RPC error returns 500 (not 200 with all-zero balance)", async () => {
    const { GET } = await import("@/app/api/v1/referrer/finance/overview/route");
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "PGRST", message: "function get_user_balance does not exist" } }));
    const r = await GET();
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toContain("does not exist");
    // Crucially, NOT a zero-balance success.
    expect(body.data).toBeUndefined();
  });
  it("a successful RPC returns the actual balance (positive control)", async () => {
    const { GET } = await import("@/app/api/v1/referrer/finance/overview/route");
    mockClient.rpc = vi.fn(async () => ({ data: [{ gross_allocated_kobo: 50000, pending_payout_kobo: 10000, approved_payout_kobo: 0, paid_kobo: 40000, available_kobo: 40000 }], error: null }));
    const r = await GET();
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toMatchObject({ gross_allocated_kobo: 50000, available_kobo: 40000 });
  });
});

// ===========================================================================
// M-S4: referrer/finance/ledger — discarded error now surfaced
// ===========================================================================
describe("M-S4: GET /api/v1/referrer/finance/ledger — discarded error surfaced", () => {
  it("a DB error (previously discarded) now returns 500", async () => {
    const { GET } = await import("@/app/api/v1/referrer/finance/ledger/route");
    setFromResult(mockClient, () => true, { data: null, error: { code: "PGRST", message: "schema leak" } });
    const r = await GET();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error.code).toBe("internal_error");
  });
});

// ===========================================================================
// M-S6: admin/roles — catalogue error + enrichment errors all surfaced
// ===========================================================================
describe("M-S6: GET /api/v1/admin/roles — catalogue + enrichment errors", () => {
  it("the roles-catalogue query error returns 500 (not empty list)", async () => {
    const { GET } = await import("@/app/api/v1/admin/roles/route");
    let call = 0;
    mockClient.from = vi.fn(() => { call++; return chain(async () => call === 1 ? { data: null, error: { code: "PGRST", message: "x" } } : { data: [], count: 0, error: null }); });
    const r = await GET();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error.code).toBe("internal_error");
  });
  it("the permission-count enrichment error returns 500 (not partial data)", async () => {
    const { GET } = await import("@/app/api/v1/admin/roles/route");
    let call = 0;
    mockClient.from = vi.fn(() => { call++; return chain(async () => call === 1 ? { data: [{ id: "r1", name: "admin" }], error: null } : call === 2 ? { data: null, error: { code: "PGRST", message: "x" } } : { data: [], count: 0, error: null }); });
    const r = await GET();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error.code).toBe("internal_error");
  });
  it("all-success returns 200 with counts (positive control)", async () => {
    const { GET } = await import("@/app/api/v1/admin/roles/route");
    let call = 0;
    mockClient.from = vi.fn(() => { call++; return chain(async () => call === 1 ? { data: [{ id: "r1", name: "admin", display_name: "Admin", description: null, is_administrative: true, is_assignable_via_api: true }], error: null } : call === 2 ? { data: [{ role_id: "r1" }, { role_id: "r1" }], error: null } : { data: [{ role_id: "r1" }], error: null }); });
    const r = await GET();
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toMatchObject([{ name: "admin", permission_count: 2, active_user_count: 1 }]);
  });
});

// ===========================================================================
// M-S7: admin/audit-logs — validation failure now 400, query error now 500
// ===========================================================================
describe("M-S7: GET /api/v1/admin/audit-logs — validation + query error", () => {
  it("invalid per_page returns 400 validation_failed (not 200 empty)", async () => {
    const { GET } = await import("@/app/api/v1/admin/audit-logs/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/audit-logs?per_page=0") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });
  it("a DB error returns 500 (not 200 empty)", async () => {
    const { GET } = await import("@/app/api/v1/admin/audit-logs/route");
    setFromResult(mockClient, () => true, { data: null, count: 0, error: { code: "PGRST", message: "x" } });
    const r = await GET(new Request("http://localhost/api/v1/admin/audit-logs") as unknown as Request);
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error.code).toBe("internal_error");
  });
});

// ===========================================================================
// M-S8: agent/assignments — validation + query error
// ===========================================================================
describe("M-S8: GET /api/v1/agent/assignments — validation + query error", () => {
  it("invalid status enum returns 400 (not 200 empty)", async () => {
    const { GET } = await import("@/app/api/v1/agent/assignments/route");
    const r = await GET(new Request("http://localhost/api/v1/agent/assignments?status=hacked") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });
  it("a DB error returns 500 (not 200 empty)", async () => {
    const { GET } = await import("@/app/api/v1/agent/assignments/route");
    setFromResult(mockClient, () => true, { data: null, count: 0, error: { code: "PGRST", message: "x" } });
    const r = await GET(new Request("http://localhost/api/v1/agent/assignments") as unknown as Request);
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error.code).toBe("internal_error");
  });
});

// ===========================================================================
// M-A1: verification/cases POST — audit RPC error must NOT be silently ignored
// ===========================================================================
describe("M-A1: POST /api/v1/verification/cases — audit RPC error surfaced", () => {
  const CASE_ROW = { id: "case-1", entity_type: "student", status: "not_submitted", submitted_at: null, created_at: "t" };
  // verification/cases POST does: (1) existing-case check .maybeSingle() → null,
  // (2) insert .single() → case row. Then audit RPC via service client.
  const setupTyped = () => fromSeq(mockClient, [
    { data: null, error: null },                // existing-case check: none
    { data: CASE_ROW, error: null },            // insert: success
  ]);
  it("a failed log_audit_event RPC returns 500 (not 201 created)", async () => {
    const { POST } = await import("@/app/api/v1/verification/cases/route");
    setupTyped();
    mockSvc.rpc = vi.fn(async () => ({ data: null, error: { code: "PGRST203", message: "audit leak" } }));
    const r = await POST(new Request("http://localhost/api/v1/verification/cases", { method: "POST", body: JSON.stringify({ entity_type: "student" }) }) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/audit event could not be recorded/);
    expect(JSON.stringify(body)).not.toContain("PGRST203");
    // The audit RPC WAS called with the correct actor/resource.
    expect(mockSvc.rpc).toHaveBeenCalledWith("log_audit_event", expect.objectContaining({ p_action: "verification.case_created", p_resource_id: "case-1", p_actor_user_id: "profile-1" }));
  });
  it("a successful audit RPC returns 201 created (positive control)", async () => {
    const { POST } = await import("@/app/api/v1/verification/cases/route");
    setupTyped();
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(new Request("http://localhost/api/v1/verification/cases", { method: "POST", body: JSON.stringify({ entity_type: "student" }) }) as unknown as Request);
    expect(r.status).toBe(201);
    const body = await jsonBody(r);
    expect(body.data).toMatchObject({ id: "case-1" });
  });
});

// ===========================================================================
// M-A2: admin/users/[id]/status — history insert + audit RPC errors
// ===========================================================================
describe("M-A2: PATCH /api/v1/admin/users/[id]/status — history + audit errors", () => {
  const STATUS_REQ = (id: string) => new Request(`http://localhost/api/v1/admin/users/${id}/status`, { method: "PATCH", body: JSON.stringify({ account_status: "suspended", reason: "policy violation" }) }) as unknown as Request;
  const PARAMS = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
  // Route flow on mockSvc: (1) profiles.select().single() → current status,
  // (2) user_status_history.insert() → history, (3) profiles.update() → status.
  // has_role RPC (target not root) returns false → allowed after 1 RPC; then
  // log_audit_event RPC after the updates.
  it("a failed user_status_history insert returns 500 BEFORE the profiles update (no partial state)", async () => {
    const { PATCH } = await import("@/app/api/v1/admin/users/[id]/status/route");
    fromSeq(mockSvc, [
      { data: { account_status: "active" }, error: null },            // current status
      { data: null, error: { code: "23505", message: "history leak" } }, // history insert fails
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: false, error: null }));   // has_role: target not root
    const r = await PATCH(STATUS_REQ("00000000-0000-4000-8000-000000000001"), PARAMS("00000000-0000-4000-8000-000000000001"));
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/history/);
    // The profiles.update (3rd from() call) must NOT have been reached.
    expect((mockSvc.from as ReturnType<typeof vi.fn>).mock.calls.length).toBe(2);
  });
  it("a failed log_audit_event RPC after a successful status update returns 500 (audit not silently lost)", async () => {
    const { PATCH } = await import("@/app/api/v1/admin/users/[id]/status/route");
    fromSeq(mockSvc, [
      { data: { account_status: "active" }, error: null },            // current status
      { data: null, error: null },                                    // history insert ok
      { data: null, error: null },                                    // profiles.update ok
    ]);
    // has_role (1 RPC, false) then log_audit_event (fails).
    let rpcCall = 0;
    mockSvc.rpc = vi.fn(async () => { rpcCall++; return rpcCall === 1 ? { data: false, error: null } : { data: null, error: { code: "PGRST", message: "audit leak" } }; });
    const r = await PATCH(STATUS_REQ("00000000-0000-4000-8000-000000000001"), PARAMS("00000000-0000-4000-8000-000000000001"));
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/audit event could not be recorded/);
    expect(JSON.stringify(body)).not.toContain("audit leak");
  });
  it("all-success returns 200 updated (positive control)", async () => {
    const { PATCH } = await import("@/app/api/v1/admin/users/[id]/status/route");
    fromSeq(mockSvc, [
      { data: { account_status: "active" }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: false, error: null }));
    const r = await PATCH(STATUS_REQ("00000000-0000-4000-8000-000000000001"), PARAMS("00000000-0000-4000-8000-000000000001"));
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toMatchObject({ updated: true, account_status: "suspended" });
  });
});

// ===========================================================================
// M-A3: admin/finance/reconciliation/[id]/resolve — audit RPC + arg-name fix
// ===========================================================================
describe("M-A3: POST /api/v1/admin/finance/reconciliation/[id]/resolve — audit + arg", () => {
  const RESOLVE_REQ = (id: string) => new Request(`http://localhost/api/v1/admin/finance/reconciliation/${id}/resolve`, { method: "POST", body: JSON.stringify({ note: "reviewed and resolved", mark_resolved: true }) }) as unknown as Request;
  const PARAMS = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
  const ATTEMPT = { id: "pa-1", reconciliation_status: "exception", reconciliation_notes: null };
  // Route flow on mockSvc: (1) payment_attempts.select().maybeSingle() → attempt,
  // (2) payment_attempts.update() → update, then rpc("log_audit_event").
  it("a failed log_audit_event RPC returns 500 (not 200 success)", async () => {
    const { POST } = await import("@/app/api/v1/admin/finance/reconciliation/[id]/resolve/route");
    fromSeq(mockSvc, [
      { data: ATTEMPT, error: null },   // attempt lookup
      { data: null, error: null },      // update ok
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: null, error: { code: "PGRST", message: "audit leak" } }));
    const r = await POST(RESOLVE_REQ("00000000-0000-4000-8000-000000000002"), PARAMS("00000000-0000-4000-8000-000000000002"));
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/audit event could not be recorded/);
  });
  it("the audit RPC is called with p_metadata (NOT the buggy p_new_value)", async () => {
    const { POST } = await import("@/app/api/v1/admin/finance/reconciliation/[id]/resolve/route");
    fromSeq(mockSvc, [
      { data: ATTEMPT, error: null },
      { data: null, error: null },
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    await POST(RESOLVE_REQ("00000000-0000-4000-8000-000000000002"), PARAMS("00000000-0000-4000-8000-000000000002"));
    const arg = (mockSvc.rpc as ReturnType<typeof vi.fn>).mock.calls.find((c: unknown[]) => c[0] === "log_audit_event")?.[1] as Record<string, unknown>;
    expect(arg).toBeDefined();
    expect(arg).toHaveProperty("p_metadata");
    expect(arg).not.toHaveProperty("p_new_value");
    expect((arg.p_metadata as Record<string, unknown>)).toMatchObject({ note: "reviewed and resolved", mark_resolved: true });
  });
});

// ===========================================================================
// M-A4: verification approve — case-status + profile-status update errors
// ===========================================================================
describe("M-A4: POST /api/v1/admin/verification/cases/[id]/approve — state-sync errors", () => {
  const APPROVE_REQ = (id: string) => new Request(`http://localhost/api/v1/admin/verification/cases/${id}/approve`, { method: "POST", body: JSON.stringify({ reason: "documents verified" }) }) as unknown as Request;
  const PARAMS = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
  const CASE_ROW = { id: "vc-1", entity_user_id: "student-1", status: "under_review", entity_type: "student" };
  // typed client: case lookup. mockSvc: (1) decision insert, (2) case-status
  // update, (3) profile-status update, then rpc("log_audit_event").
  it("a failed verification_cases.update returns 500 (decision recorded but state stale → observable)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/approve/route");
    setFromResult(mockClient, () => true, { data: CASE_ROW, error: null });
    fromSeq(mockSvc, [
      { data: null, error: null },                                        // decision insert ok
      { data: null, error: { code: "PGRST", message: "case leak" } },     // case-status update fails
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(APPROVE_REQ("00000000-0000-4000-8000-000000000003"), PARAMS("00000000-0000-4000-8000-000000000003"));
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/case status could not be updated/);
  });
  it("a failed profile-status update returns 500 (case updated but profile stale → observable)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/approve/route");
    setFromResult(mockClient, () => true, { data: CASE_ROW, error: null });
    fromSeq(mockSvc, [
      { data: null, error: null },                                        // decision insert ok
      { data: null, error: null },                                        // case-status update ok
      { data: null, error: { code: "PGRST", message: "profile leak" } },  // profile-status update fails
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(APPROVE_REQ("00000000-0000-4000-8000-000000000003"), PARAMS("00000000-0000-4000-8000-000000000003"));
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error.message).toMatch(/profile verification status could not be synced/);
  });
  it("all-success returns 200 approved (positive control)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/approve/route");
    setFromResult(mockClient, () => true, { data: CASE_ROW, error: null });
    fromSeq(mockSvc, [
      { data: null, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(APPROVE_REQ("00000000-0000-4000-8000-000000000003"), PARAMS("00000000-0000-4000-8000-000000000003"));
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toMatchObject({ decided: true, decision: "approved", status: "approved" });
  });
});

// ===========================================================================
// M-A5: student/bookings/[id]/payment POST — post-init write errors
// ===========================================================================
describe("M-A5: POST /api/v1/student/bookings/[id]/payment — post-init write errors", () => {
  const PAY_REQ = (id: string) => new Request(`http://localhost/api/v1/student/bookings/${id}/payment`, { method: "POST" }) as unknown as Request;
  const PARAMS = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
  // typed client: create_payment_attempt RPC. mockSvc: (1) payment_attempts
  // stamp update, (2) audit_logs insert. Paystack stubbed to succeed.
  const setupAttempt = () => { mockClient.rpc = vi.fn(async () => ({ data: [{ attempt_id: "pa-1", reference: "ref-1", amount_kobo: 50000, student_email: "s@x.com" }], error: null })); };
  it("a failed payment_attempts stamp returns 500 (not 200 with auth URL)", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    setupAttempt();
    fromSeq(mockSvc, [
      { data: null, error: { code: "PGRST", message: "stamp leak" } },  // stamp fails
    ]);
    const r = await POST(PAY_REQ("00000000-0000-4000-8000-000000000004"), PARAMS("00000000-0000-4000-8000-000000000004"));
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error!.code).toBe("internal_error");
    expect(body.error!.message).toMatch(/attempt could not be updated/);
  });
  it("a failed audit_logs.insert returns 500 (audit not silently lost)", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    setupAttempt();
    fromSeq(mockSvc, [
      { data: null, error: null },                                        // stamp ok
      { data: null, error: { code: "PGRST", message: "audit leak" } },   // audit insert fails
    ]);
    const r = await POST(PAY_REQ("00000000-0000-4000-8000-000000000004"), PARAMS("00000000-0000-4000-8000-000000000004"));
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error!.code).toBe("internal_error");
    expect(body.error!.message).toMatch(/audit event could not be recorded/);
  });
  it("all-success returns 200 with authorization_url (positive control)", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    setupAttempt();
    fromSeq(mockSvc, [
      { data: null, error: null },
      { data: null, error: null },
    ]);
    const r = await POST(PAY_REQ("00000000-0000-4000-8000-000000000004"), PARAMS("00000000-0000-4000-8000-000000000004"));
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toMatchObject({ authorization_url: "https://paystack/xxx", reference: "ref-1" });
  });
});

// ===========================================================================
// Authorization preservation — all routes still gate on requirePermission*
// ===========================================================================
describe("authorization preserved across fixed routes", () => {
  it("student/notifications requires student.notifications.read_own", async () => {
    const auth = await import("@/lib/auth/authorization");
    (auth.requirePermission as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("403"));
    const { GET } = await import("@/app/api/v1/student/notifications/route");
    await GET(new Request("http://localhost/api/v1/student/notifications") as unknown as Request);
    expect(auth.requirePermission).toHaveBeenCalledWith("student.notifications.read_own");
    (auth.requirePermission as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_PROFILE);
  });
});
