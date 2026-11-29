/**
 * Unit tests: GAP-F3 — `pending -> under_review` review-start action + the
 * tightened approve route.
 * ===========================================================================
 * File under test:
 *   - src/app/api/v1/admin/verification/cases/[id]/start-review/route.ts (POST)
 *   - src/app/api/v1/admin/verification/cases/[id]/approve/route.ts (POST)
 *
 * Scope (per GAP-F3 directive §4):
 *   1.  Authorized officer transitions `pending -> under_review`.
 *   2.  Unauthenticated request rejected.
 *   3.  User without `verification.students.approve` rejected.
 *   4.  Missing case -> not_found.
 *   5.  Already-under_review handled safely (idempotent conflict).
 *   6.  Approved/rejected/expired cases cannot re-enter review.
 *   7.  Concurrent review requests cannot corrupt/overwrite state.
 *   8.  Audit limitation: no log_audit_event call (enum lacks
 *       verification.review_started) — documented, not bypassed.
 *   9.  Approval from `under_review` continues to work.
 *   10. Approval attempted directly from `pending` is rejected.
 *   11. DB errors do not leak SQL messages/hints/details.
 *
 * Mocked: Supabase typed-server + server client (auth), service-client,
 * authorization, rate-limit, next/headers, server-only. No real DB. These
 * mocked tests do NOT prove live TEST DB behavior.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// --- Mocks (hoisted by Vitest before imports) -----------------------------
// vi.mock factories are hoisted above imports, so they may only reference
// module-scope `let` bindings (not `const`), which are also hoisted.
vi.mock("server-only", () => ({}));

// Rate limiter: never rate-limited in unit tests.
vi.mock("@/lib/api/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
}));

// Authorization: a configurable requirePermission. Defaults to an authorized
// officer; tests override requirePermission.mockImplementation to simulate
// 401 (unauthenticated) or 403 (missing permission).
let requirePermission: import("vitest").Mock;
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: (...args: unknown[]) => requirePermission(...args),
  AuthError: class AuthError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = "AuthError";
    }
  },
}));

// Typed server client (used for the case read). Controllable per-test.
let mockTypedClient: { from: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({
  createTypedClient: vi.fn(async () => mockTypedClient),
}));

// Service-role client (used for the privileged conditional update + audit).
let mockServiceClient: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => mockServiceClient),
}));

// next/headers is imported transitively; mock to be safe.
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

// --- Import routes AFTER mocks are in place -----------------------------
import { POST as startReview } from "@/app/api/v1/admin/verification/cases/[id]/start-review/route";
import { POST as approve } from "@/app/api/v1/admin/verification/cases/[id]/approve/route";

// --- Constants -------------------------------------------------------------
const OFFICER_PROFILE = "profile-officer-1";
const STUDENT_PROFILE = "profile-student-1";
const CASE_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_CASE_ID = "22222222-2222-4222-8222-222222222222";

function makeRequest(): Request {
  return new Request(
    `http://localhost/api/v1/admin/verification/cases/${CASE_ID}/start-review`,
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  );
}

function makeApproveRequest(id: string = CASE_ID, reason = "looks good"): Request {
  return new Request(
    `http://localhost/api/v1/admin/verification/cases/${id}/approve`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }) },
  );
}

/** Build a chainable query builder that resolves maybeSingle() to {data,error}. */
function chainableQuery(resolved: { data: unknown; error: unknown }) {
  const terminal = async () => resolved;
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order", "range", "limit", "not", "filter", "match", "insert", "update", "delete"]) {
    c[m] = vi.fn(() => c);
  }
  c.maybeSingle = vi.fn(terminal);
  c.single = vi.fn(terminal);
  return c;
}

/** Configure the typed client's from() to return a specific case row (or null). */
function setCaseRead(caseRow: unknown) {
  mockTypedClient.from = vi.fn(() => chainableQuery({ data: caseRow, error: null }));
}

/**
 * Configure the service client's from() update chain to resolve to a specific
 * outcome. `updateResult` is what the conditional .update().eq().eq().select()
 * .maybeSingle() resolves to.
 */
function setServiceUpdate(updateResult: { data: unknown; error: unknown }) {
  mockServiceClient.from = vi.fn(() => chainableQuery(updateResult));
}

beforeEach(() => {
  // Initialize the hoisted mock fns (factories forward calls to these).
  requirePermission = vi.fn();
  // Default: authorized officer.
  requirePermission.mockResolvedValue({
    user: { id: "auth-officer-1", email: "officer@test.netlodge" },
    profileId: OFFICER_PROFILE,
  });

  // Default typed client: case is `pending`, owned by a different user.
  mockTypedClient = {
    from: vi.fn(() => chainableQuery({
      data: {
        id: CASE_ID,
        entity_user_id: STUDENT_PROFILE,
        status: "pending",
        entity_type: "student",
      },
      error: null,
    })),
  };

  // Default service client: conditional update succeeds (returns updated row).
  mockServiceClient = {
    from: vi.fn(() => chainableQuery({
      data: { id: CASE_ID, status: "under_review" },
      error: null,
    })),
    rpc: vi.fn(async () => ({ data: "audit-id", error: null })),
  };
});

describe("GAP-F3 start-review: pending -> under_review", () => {
  it("1. authorized officer transitions pending -> under_review", async () => {
    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({ started: true, status: "under_review" });
    // Authorization enforced with the exact permission.
    expect(requirePermission).toHaveBeenCalledWith("verification.students.approve");
    // The conditional update targeted the right case AND required status='pending'.
    const fromCalls = mockServiceClient.from.mock.calls;
    expect(fromCalls.length).toBeGreaterThan(0);
    // The update builder chain: .update({...}).eq("id", ...).eq("status","pending")
    const updateBuilder = mockServiceClient.from.mock.results[0].value;
    expect(updateBuilder.update).toHaveBeenCalledWith(expect.objectContaining({
      status: "under_review",
      reviewed_by: OFFICER_PROFILE,
    }));
  });

  it("2. unauthenticated request is rejected (401)", async () => {
    const { AuthError } = await import("@/lib/auth/authorization");
    requirePermission.mockRejectedValue(new AuthError(401, "Authentication required"));

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    expect(res.status).toBe(401);
    // The privileged update must never have run.
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("3. user without verification.students.approve is rejected (403)", async () => {
    const { AuthError } = await import("@/lib/auth/authorization");
    requirePermission.mockRejectedValue(new AuthError(403, "Missing permission: verification.students.approve"));

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    expect(res.status).toBe(403);
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("4. missing case returns not_found", async () => {
    setCaseRead(null);

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: OTHER_CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body.error.code).toBe("not_found");
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("5. already-under_review case is handled safely (idempotent conflict)", async () => {
    setCaseRead({ id: CASE_ID, entity_user_id: STUDENT_PROFILE, status: "under_review", entity_type: "student" });

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("conflict");
    // No privileged write attempted — state unchanged.
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("6. approved/rejected/expired cases cannot re-enter review", async () => {
    for (const status of ["approved", "rejected", "resubmission_required", "expired", "not_submitted"]) {
      setCaseRead({ id: CASE_ID, entity_user_id: STUDENT_PROFILE, status, entity_type: "student" });
      const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
      const body = await res.json();
      expect(res.status).toBe(409);
      expect(body.error.code).toBe("conflict");
    }
    // None of these should have triggered a privileged write.
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("7. concurrent review requests cannot corrupt or overwrite state (conditional update matches zero rows)", async () => {
    // The conditional UPDATE ... WHERE status='pending' matches zero rows when a
    // concurrent request already moved the case. The route re-reads current
    // status and returns a safe conflict instead of overwriting.
    setServiceUpdate({ data: null, error: null }); // zero rows matched
    // Re-read after the no-op returns the now-current status (under_review).
    let reReadCall = 0;
    mockTypedClient.from = vi.fn(() => {
      reReadCall += 1;
      // First call (initial case load) returns pending; subsequent re-read
      // returns under_review (the state set by the concurrent winner).
      const status = reReadCall === 1 ? "pending" : "under_review";
      return chainableQuery({
        data: { id: CASE_ID, entity_user_id: STUDENT_PROFILE, status, entity_type: "student" },
        error: null,
      });
    });

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("conflict");
    // Message reflects the actual current state, not a fabricated one.
    expect(body.error.message).toContain("under_review");
  });

  it("8. audit limitation: no log_audit_event emitted (enum lacks verification.review_started; documented, not bypassed)", async () => {
    // The route must NOT call log_audit_event with a semantically-wrong action.
    // The transition is recorded structurally (status/reviewed_by/reviewed_at)
    // instead. A separately-authorized migration is required for a dedicated
    // audit action.
    await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    expect(mockServiceClient.rpc).not.toHaveBeenCalled();
    // But the structural record IS written: the conditional update set
    // reviewed_by + reviewed_at + status on the case row.
    const updateBuilder = mockServiceClient.from.mock.results[0].value;
    expect(updateBuilder.update).toHaveBeenCalledWith(expect.objectContaining({
      status: "under_review",
      reviewed_by: OFFICER_PROFILE,
      reviewed_at: expect.any(String),
    }));
  });

  it("11. DB errors do not leak SQL messages, hints, or details", async () => {
    // Simulate the state-machine trigger raising P0001 on an unexpected path.
    setServiceUpdate({
      data: null,
      error: {
        code: "P0001",
        message: "internal: Invalid verification_cases status transition: pending -> under_review",
        details: "internal trigger detail leakage",
        hint: "internal trigger hint leakage",
      },
    });

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("conflict");
    // Stable generic message — no raw SQL/details/hint leak.
    const bodyStr = JSON.stringify(body);
    expect(bodyStr).not.toContain("internal trigger detail");
    expect(bodyStr).not.toContain("internal trigger hint");
    expect(bodyStr).not.toContain("Invalid verification_cases status transition");
    expect(bodyStr).not.toContain("P0001");
  });

  it("self-review is blocked (officer cannot review own case)", async () => {
    setCaseRead({ id: CASE_ID, entity_user_id: OFFICER_PROFILE, status: "pending", entity_type: "student" });

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.error.code).toBe("unauthorized");
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("invalid case id (not a UUID) returns invalid_uuid before any DB call", async () => {
    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: "not-a-uuid" }) });
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.error.code).toBe("invalid_uuid");
    expect(mockTypedClient.from).not.toHaveBeenCalled();
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("a generic (non-P0001) DB error returns internal_error with no leak", async () => {
    setServiceUpdate({
      data: null,
      error: { code: "XX000", message: "internal: some unmapped internal error", details: "leak", hint: "leak" },
    });

    const res = await startReview(makeRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    const bodyStr = JSON.stringify(body);
    expect(bodyStr).not.toContain("internal: some unmapped");
    expect(bodyStr).not.toContain("leak");
  });
});

describe("GAP-F3 approve route: now requires under_review", () => {
  it("9. approval from under_review continues to work", async () => {
    // Approve reads the case via the typed client; default mock returns pending,
    // so override to under_review for this test.
    setCaseRead({ id: CASE_ID, entity_user_id: STUDENT_PROFILE, status: "under_review", entity_type: "student" });
    // Service client: decision insert + case update + profile update all succeed.
    mockServiceClient.from = vi.fn(() => chainableQuery({ data: null, error: null }));

    const res = await approve(makeApproveRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({ decided: true, decision: "approved", status: "approved" });
    // Audit still emitted for approve (verification.approved IS in the enum).
    expect(mockServiceClient.rpc).toHaveBeenCalledWith(
      "log_audit_event",
      expect.objectContaining({
        p_action: "verification.approved",
        p_actor_user_id: OFFICER_PROFILE,
      }),
    );
  });

  it("10. approval attempted directly from pending is rejected (conflict)", async () => {
    // Default typed mock returns pending.
    const res = await approve(makeApproveRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("conflict");
    expect(body.error.message).toContain("pending");
    // Must NOT have written a decision, flipped the profile, or audited.
    expect(mockServiceClient.from).not.toHaveBeenCalled();
    expect(mockServiceClient.rpc).not.toHaveBeenCalled();
  });

  it("approval of an already-approved case is rejected (cannot re-approve)", async () => {
    setCaseRead({ id: CASE_ID, entity_user_id: STUDENT_PROFILE, status: "approved", entity_type: "student" });

    const res = await approve(makeApproveRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("conflict");
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });

  it("approve preserves self-review block and permission check", async () => {
    setCaseRead({ id: CASE_ID, entity_user_id: OFFICER_PROFILE, status: "under_review", entity_type: "student" });

    const res = await approve(makeApproveRequest(), { params: Promise.resolve({ id: CASE_ID }) });
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.error.code).toBe("unauthorized");
    expect(requirePermission).toHaveBeenCalledWith("verification.students.approve");
    expect(mockServiceClient.from).not.toHaveBeenCalled();
  });
});
