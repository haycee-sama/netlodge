/**
 * API-2 Batch 4 — admin message leaks and miscellaneous validation risks.
 * ===========================================================================
 * Covers M-X1–M-X6 + L-7 from docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md.
 *
 * M-X1 — student/favourites dead `|| true` operand removed (behavior unchanged).
 * M-X2 — student/discover no longer calls requireAccountActive() twice.
 * M-X3 — support/tickets validates status/priority/category (400 on invalid,
 *        no silent drop → 200 unfiltered).
 * M-X4 — admin/verification/cases/[id] checks error on all 3 sub-queries.
 * M-X5 — admin/users/[id] checks error on the user_roles query.
 * M-X6 — admin/users/[id]/status uses .maybeSingle() + checks error (DB error
 *        no longer masked as 404).
 * L-7  — 6 admin routes no longer forward raw RPC `m`/`msg` in fail(); stable
 *        client-safe strings preserve the code.
 *
 * Tests assert observable route behavior, not implementation details. No real
 * database, no live providers.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_AUTH = { user: { id: "auth-user-1" }, profileId: "profile-1" };
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => MOCK_AUTH),
  requirePermissionAnyOf: vi.fn(async () => MOCK_AUTH),
  requireAccountActive: vi.fn(async () => MOCK_AUTH),
  assertCanManageTargetUser: vi.fn(async () => true),
  requireMfaForRootAdminTarget: vi.fn(async () => undefined),
}));

let mockClient: { rpc: ReturnType<typeof vi.fn>; from: ReturnType<typeof vi.fn> };
let mockSvc: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => mockClient) }));
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => mockSvc),
  serviceClientUntyped: vi.fn(() => mockSvc),
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })) }));
vi.mock("@/lib/api/request-context", () => ({ getRequestContext: () => ({ user_agent: "ua", correlation_id: "cid" }) }));

/** Build a chainable thenable whose terminal result is configurable per-call. */
function chain(terminal: () => Promise<{ data?: unknown; count?: number; error?: unknown }>) {
  const c: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => terminal().then(resolve),
    catch: (_r: unknown, reject: (e: unknown) => void) => terminal().catch(reject),
  };
  for (const m of ["select", "insert", "update", "delete", "upsert", "eq", "neq", "in", "not", "is", "order", "range", "limit", "filter", "match", "single", "maybeSingle"]) {
    c[m] = vi.fn((..._a: unknown[]) => c);
  }
  return c;
}

/**
 * Configure `.from()` to return DIFFERENT terminal results per sequential call.
 * `.single()`/`.maybeSingle()` honor the same per-call result.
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

beforeEach(() => {
  mockClient = {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(() => chain(async () => ({ data: [], count: 0, error: null }))),
  };
  mockSvc = {
    from: vi.fn(() => chain(async () => ({ data: null, error: null }))),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  };
});

function jsonBody(r: Response) { return r.json() as Promise<{ data?: unknown; meta?: unknown; error: { code: string; message: string; correlationId: string; details?: unknown } }>; }

// ===========================================================================
// M-X3: support/tickets — invalid filters must 400, not silently drop
// ===========================================================================
describe("M-X3: GET /api/v1/support/tickets", () => {
  const REQ = (q = "") => new Request(`http://localhost/api/v1/support/tickets${q}`) as unknown as Request;

  it("an invalid status returns 400 validation_failed (not 200 unfiltered)", async () => {
    const { GET } = await import("@/app/api/v1/support/tickets/route");
    fromSeq(mockClient, [{ data: [], count: 0, error: null }]);
    const r = await GET(REQ("?status=bogus"));
    expect(r.status).toBe(400);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("validation_failed");
  });

  it("an invalid priority returns 400 validation_failed", async () => {
    const { GET } = await import("@/app/api/v1/support/tickets/route");
    fromSeq(mockClient, [{ data: [], count: 0, error: null }]);
    const r = await GET(REQ("?priority=critical"));
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });

  it("an invalid category returns 400 validation_failed", async () => {
    const { GET } = await import("@/app/api/v1/support/tickets/route");
    fromSeq(mockClient, [{ data: [], count: 0, error: null }]);
    const r = await GET(REQ("?category=nonexistent"));
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });

  it("a valid status filter returns 200 (filter still applies)", async () => {
    const { GET } = await import("@/app/api/v1/support/tickets/route");
    fromSeq(mockClient, [{ data: [{ id: "t1" }], count: 1, error: null }]);
    const r = await GET(REQ("?status=open"));
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toHaveLength(1);
  });

  it("no filters returns 200 with the queue", async () => {
    const { GET } = await import("@/app/api/v1/support/tickets/route");
    fromSeq(mockClient, [{ data: [{ id: "t1" }, { id: "t2" }], count: 2, error: null }]);
    const r = await GET(REQ());
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toHaveLength(2);
  });

  it("a DB error on the queue query returns 500 (Batch 3 M-S2 preserved)", async () => {
    const { GET } = await import("@/app/api/v1/support/tickets/route");
    fromSeq(mockClient, [{ data: null, count: 0, error: { code: "PGRST", message: "queue leak" } }]);
    const r = await GET(REQ());
    expect(r.status).toBe(500);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("queue leak");
  });
});

// ===========================================================================
// M-X4: admin/verification/cases/[id] — all 3 sub-queries' errors checked
// ===========================================================================
describe("M-X4: GET /api/v1/admin/verification/cases/[id]", () => {
  const CASE_ID = "00000000-0000-4000-8000-000000000040";
  const PARAMS = () => ({ params: Promise.resolve({ id: CASE_ID }) }) as never;
  const REQ = () => new Request(`http://localhost/api/v1/admin/verification/cases/${CASE_ID}`) as unknown as Request;
  const CASE_ROW = { id: CASE_ID, entity_type: "student", entity_user_id: "s1", status: "under_review", submitted_at: null, reviewed_at: null, decision_notes: null, created_at: null };

  it("a DB error on the case lookup returns 500 (no leak)", async () => {
    const { GET } = await import("@/app/api/v1/admin/verification/cases/[id]/route");
    fromSeq(mockClient, [{ data: null, error: { code: "PGRST", message: "case leak" } }]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(500);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("case leak");
  });

  it("a DB error on the documents sub-query returns 500 (not silently [])", async () => {
    const { GET } = await import("@/app/api/v1/admin/verification/cases/[id]/route");
    fromSeq(mockClient, [
      { data: CASE_ROW, error: null },
      { data: null, error: { code: "PGRST", message: "docs leak" } },
    ]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(500);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("docs leak");
  });

  it("a DB error on the decisions sub-query returns 500 (not silently [])", async () => {
    const { GET } = await import("@/app/api/v1/admin/verification/cases/[id]/route");
    fromSeq(mockClient, [
      { data: CASE_ROW, error: null },
      { data: [{ id: "doc1" }], error: null },
      { data: null, error: { code: "PGRST", message: "decisions leak" } },
    ]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(500);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("decisions leak");
  });

  it("all sub-queries succeed → 200 with full detail", async () => {
    const { GET } = await import("@/app/api/v1/admin/verification/cases/[id]/route");
    fromSeq(mockClient, [
      { data: CASE_ROW, error: null },
      { data: [{ id: "doc1" }], error: null },
      { data: [], error: null },
    ]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toMatchObject({ id: CASE_ID, documents: [{ id: "doc1" }], decisions: [] });
  });

  it("a missing case returns 404", async () => {
    const { GET } = await import("@/app/api/v1/admin/verification/cases/[id]/route");
    fromSeq(mockClient, [{ data: null, error: null }]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(404);
  });
});

// ===========================================================================
// M-X5: admin/users/[id] — user_roles query error checked
// ===========================================================================
describe("M-X5: GET /api/v1/admin/users/[id]", () => {
  const USER_ID = "00000000-0000-4000-8000-000000000050";
  const PARAMS = () => ({ params: Promise.resolve({ id: USER_ID }) }) as never;
  const REQ = () => new Request(`http://localhost/api/v1/admin/users/${USER_ID}`) as unknown as Request;
  const PROFILE = { id: USER_ID, email: "u@x.com", first_name: "U", last_name: "S", phone: null, avatar_url: null, account_status: "active", email_verified_at: null, phone_verified_at: null, created_at: null };

  it("a DB error on the user_roles query returns 500 (not silently roles:[])", async () => {
    const { GET } = await import("@/app/api/v1/admin/users/[id]/route");
    fromSeq(mockClient, [
      { data: PROFILE, error: null },
      { data: null, error: { code: "PGRST", message: "roles leak" } },
    ]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(500);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("roles leak");
  });

  it("both queries succeed → 200 with roles", async () => {
    const { GET } = await import("@/app/api/v1/admin/users/[id]/route");
    fromSeq(mockClient, [
      { data: PROFILE, error: null },
      { data: [{ status: "active", assigned_at: null, expires_at: null, revoked_at: null, roles: { name: "student", display_name: "Student" } }], error: null },
    ]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect((body.data as { roles: unknown[] }).roles).toHaveLength(1);
  });

  it("a missing user returns 404", async () => {
    const { GET } = await import("@/app/api/v1/admin/users/[id]/route");
    fromSeq(mockClient, [{ data: null, error: null }]);
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(404);
  });
});

// ===========================================================================
// M-X6: admin/users/[id]/status — .single() → .maybeSingle() + error check
// ===========================================================================
describe("M-X6: PATCH /api/v1/admin/users/[id]/status", () => {
  const USER_ID = "00000000-0000-4000-8000-000000000060";
  const PARAMS = () => ({ params: Promise.resolve({ id: USER_ID }) }) as never;
  const REQ = (body: unknown) => new Request(`http://localhost/api/v1/admin/users/${USER_ID}/status`, { method: "PATCH", body: JSON.stringify(body) }) as unknown as Request;

  // T3 / FZ-6 (migration 0130): the route no longer does a direct service_role
  // lookup on profiles. It calls has_role (root_admin backstop) and then the
  // set_user_account_status SECURITY DEFINER RPC, which does the history +
  // status + audit in one tx. Both calls go through mockSvc.rpc (the file's
  // vi.mock routes serviceClient() and serviceClientUntyped() to the same
  // mockSvc object). This helper drives the two-call rpc sequence.

  /** Drive mockSvc.rpc so has_role → hasRoleData (call 1) and
   *  set_user_account_status → statusData/statusError (call 2). */
  function setRpcSeq(hasRoleData: boolean, statusResult: { data?: unknown; error?: unknown }) {
    mockSvc.rpc = vi.fn(async (name: string) => {
      if (name === "has_role") return { data: hasRoleData, error: null };
      if (name === "set_user_account_status") return { data: statusResult.data ?? null, error: statusResult.error ?? null };
      return { data: null, error: null };
    });
  }

  it("a missing user returns 404", async () => {
    const { PATCH } = await import("@/app/api/v1/admin/users/[id]/status/route");
    // has_role → false (target not root, so the actor check is skipped); the
    // set_user_account_status RPC raises "User not found" → 404 not_found.
    setRpcSeq(false, { data: null, error: { message: "User not found" } });
    const r = await PATCH(REQ({ account_status: "suspended", reason: "spam" }), PARAMS());
    expect(r.status).toBe(404);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("not_found");
  });

  it("a set_user_account_status RPC error returns 500", async () => {
    const { PATCH } = await import("@/app/api/v1/admin/users/[id]/status/route");
    // has_role → false; set_user_account_status raises a generic DB error. The
    // raw message must NOT leak to the client (stable internal_error code).
    setRpcSeq(false, { data: null, error: { code: "PGRST", message: "db leak" } });
    const r = await PATCH(REQ({ account_status: "suspended", reason: "spam" }), PARAMS());
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toContain("db leak");
  });

  it("a valid status change proceeds (set_user_account_status RPC succeeds)", async () => {
    const { PATCH } = await import("@/app/api/v1/admin/users/[id]/status/route");
    // has_role → false (ordinary target); set_user_account_status succeeds.
    setRpcSeq(false, { data: "user-id", error: null });
    const r = await PATCH(REQ({ account_status: "suspended", reason: "spam" }), PARAMS());
    expect(r.status).toBe(200);
  });
});

// ===========================================================================
// L-7: raw RPC message not forwarded in fail()
// ===========================================================================
describe("L-7: raw RPC message not leaked to clients", () => {
  const PARAMS = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

  it("admin/users/[id]/roles POST — missing_permission does not leak raw RPC msg", async () => {
    const { POST } = await import("@/app/api/v1/admin/users/[id]/roles/route");
    const id = "00000000-0000-4000-8000-000000000070";
    const role_id = "00000000-0000-4000-8000-000000000079";
    // roles lookup (via typed client .from) returns a role; RPC returns the error.
    fromSeq(mockClient, [{ data: { id: role_id, name: "support_staff" }, error: null }]);
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "42501", message: "Missing permission: admin.users.manage — internal detail SECRET" } }));
    const r = await POST(new Request(`http://localhost/api/v1/admin/users/${id}/roles`, { method: "POST", body: JSON.stringify({ role_id, reason: "onboarding" }) }) as unknown as Request, PARAMS(id));
    expect(r.status).toBe(403);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("missing_permission");
    expect(JSON.stringify(body)).not.toContain("SECRET");
    expect(JSON.stringify(body)).not.toContain("internal detail");
  });

  it("admin/finance/payouts/[id]/approve POST — missing_permission does not leak raw RPC msg", async () => {
    const { POST } = await import("@/app/api/v1/admin/finance/payouts/[id]/approve/route");
    const id = "00000000-0000-4000-8000-000000000071";
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "42501", message: "Missing permission: finance.payout.review — SECRET" } }));
    const r = await POST(new Request(`http://localhost/api/v1/admin/finance/payouts/${id}/approve`, { method: "POST" }) as unknown as Request, PARAMS(id));
    expect(r.status).toBe(403);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("missing_permission");
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });

  it("admin/finance/payouts/[id]/reject POST — missing_permission does not leak raw RPC msg", async () => {
    const { POST } = await import("@/app/api/v1/admin/finance/payouts/[id]/reject/route");
    const id = "00000000-0000-4000-8000-000000000072";
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "42501", message: "Missing permission: finance.payout.review — SECRET" } }));
    const r = await POST(new Request(`http://localhost/api/v1/admin/finance/payouts/${id}/reject`, { method: "POST", body: JSON.stringify({ reason: "fraud" }) }) as unknown as Request, PARAMS(id));
    expect(r.status).toBe(403);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("SECRET");
  });

  it("admin/finance/refunds/[id]/approve POST — missing_permission does not leak raw RPC msg", async () => {
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/approve/route");
    const id = "00000000-0000-4000-8000-000000000073";
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "42501", message: "Missing permission: finance.refund.review — SECRET" } }));
    const r = await POST(new Request(`http://localhost/api/v1/admin/finance/refunds/${id}/approve`, { method: "POST", body: JSON.stringify({ reason: "approved" }) }) as unknown as Request, PARAMS(id));
    expect(r.status).toBe(403);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("SECRET");
  });

  it("admin/finance/refunds/[id]/reject POST — missing_permission does not leak raw RPC msg", async () => {
    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/reject/route");
    const id = "00000000-0000-4000-8000-000000000074";
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "42501", message: "Missing permission: finance.refund.review — SECRET" } }));
    const r = await POST(new Request(`http://localhost/api/v1/admin/finance/refunds/${id}/reject`, { method: "POST", body: JSON.stringify({ reason: "Fraud evidence found" }) }) as unknown as Request, PARAMS(id));
    expect(r.status).toBe(403);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("SECRET");
  });

  it("admin/risk/flags POST — validation_failed does not leak raw RPC msg", async () => {
    const { POST } = await import("@/app/api/v1/admin/risk/flags/route");
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "P0001", message: "subject_id is required — SECRET" } }));
    const r = await POST(new Request("http://localhost/api/v1/admin/risk/flags", { method: "POST", body: JSON.stringify({ category: "other", severity: "low", title: "Test flag", description: "A test description", subject_type: "user" }) }) as unknown as Request);
    expect(r.status).toBe(400);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("validation_failed");
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });

  it("admin/risk/flags/[id]/notes POST — validation_failed does not leak raw RPC msg", async () => {
    const { POST } = await import("@/app/api/v1/admin/risk/flags/[id]/notes/route");
    const id = "00000000-0000-4000-8000-000000000076";
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "P0001", message: "note body required — SECRET" } }));
    const r = await POST(new Request(`http://localhost/api/v1/admin/risk/flags/${id}/notes`, { method: "POST", body: JSON.stringify({ body: "" }) }) as unknown as Request, PARAMS(id));
    expect(r.status).toBe(400);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("SECRET");
  });

  it("a valid role assignment still succeeds (200) — contract preserved", async () => {
    const { POST } = await import("@/app/api/v1/admin/users/[id]/roles/route");
    const id = "00000000-0000-4000-8000-000000000077";
    const role_id = "00000000-0000-4000-8000-000000000088";
    fromSeq(mockClient, [{ data: { id: role_id, name: "support_staff" }, error: null }]);
    mockClient.rpc = vi.fn(async () => ({ data: "assignment-id", error: null }));
    const r = await POST(new Request(`http://localhost/api/v1/admin/users/${id}/roles`, { method: "POST", body: JSON.stringify({ role_id, reason: "onboarding" }) }) as unknown as Request, PARAMS(id));
    expect(r.status).toBe(200);
  });
});

// ===========================================================================
// M-X1 + M-X2: behavioral smoke (no-leak, contract preserved)
// ===========================================================================
describe("M-X1/M-X2: student/favourites + student/discover (behavior preserved)", () => {
  it("M-X2: discover GET requires active account once and returns 200", async () => {
    const { GET } = await import("@/app/api/v1/student/discover/route");
    fromSeq(mockClient, [{ data: [], count: 0, error: null }]);
    const r = await GET(new Request("http://localhost/api/v1/student/discover") as unknown as Request);
    expect(r.status).toBe(200);
    const { requireAccountActive } = await import("@/lib/auth/authorization");
    expect(requireAccountActive).toHaveBeenCalledTimes(1);
  });

  it("M-X1: favourites POST still rejects a property-level duplicate (409)", async () => {
    const { POST } = await import("@/app/api/v1/student/favourites/route");
    // existing property-level favourite found → duplicate
    fromSeq(mockClient, [
      { data: { id: "fav-1" }, error: null },  // existing lookup
      { data: { id: "fav-1" }, error: null },  // existingNull lookup (unit_id null branch)
    ]);
    const r = await POST(new Request("http://localhost/api/v1/student/favourites", { method: "POST", body: JSON.stringify({ property_id: "00000000-0000-4000-8000-000000000080" }) }) as unknown as Request);
    expect(r.status).toBe(409);
  });

  it("M-X1: favourites POST still rejects a unit-level duplicate (409)", async () => {
    const { POST } = await import("@/app/api/v1/student/favourites/route");
    // existing found, unit_id provided → existingUnit found → duplicate
    fromSeq(mockClient, [
      { data: { id: "fav-1" }, error: null },  // existing lookup
      { data: { id: "fav-1" }, error: null },  // existingUnit lookup
    ]);
    const r = await POST(new Request("http://localhost/api/v1/student/favourites", { method: "POST", body: JSON.stringify({ property_id: "00000000-0000-4000-8000-000000000081", unit_id: "00000000-0000-4000-8000-000000000082" }) }) as unknown as Request);
    expect(r.status).toBe(409);
  });

  it("M-X1: favourites POST inserts when no duplicate exists (200/201)", async () => {
    const { POST } = await import("@/app/api/v1/student/favourites/route");
    // Route flow: properties lookup (found) → existing lookup (null) → insert.
    fromSeq(mockClient, [
      { data: { id: "p1", status: "published" }, error: null },  // properties lookup
      { data: null, error: null },                                // existing lookup → null
      { data: { id: "new-fav" }, error: null },                   // insert
    ]);
    const r = await POST(new Request("http://localhost/api/v1/student/favourites", { method: "POST", body: JSON.stringify({ property_id: "00000000-0000-4000-8000-000000000083" }) }) as unknown as Request);
    expect(r.status).toBeLessThan(400);
  });
});
