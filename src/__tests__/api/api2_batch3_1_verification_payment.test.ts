/**
 * API-2 Batch 3.1 — close M-A4 and M-A5 acceptance risks.
 * ===========================================================================
 * Focused remediation for the two issues exposed during API-2 Batch 3:
 *
 * M-A4 — verification reject/request-correction accepted `pending` cases, but
 * the DB state machine (migration 0103 verification_cases_guard_status_transition)
 * only permits `under_review -> rejected | resubmission_required`. The previous
 * code inserted a decision row then failed the case-status UPDATE, leaving the
 * case with a recorded decision but a stale `pending` status. Batch 3.1 tightens
 * both routes to require `under_review` (matching approve) and rejects a `pending`
 * case with a stable conflict BEFORE any decision row is written.
 *
 * M-A5 — after Paystack initialization, a failed post-init stamp/audit returned
 * 500. On retry create_payment_attempt returns the SAME attempt+reference
 * (idempotent), and the route re-called Paystack. Batch 3.1 adds an
 * application-owned idempotency safeguard: before calling Paystack, do a scoped
 * RLS read of the attempt's paystack_authorization_url; if one already exists,
 * return it directly WITHOUT re-calling Paystack.
 *
 * Tests assert observable route behavior + relevant provider/RPC calls.
 * No real database, no live Paystack.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_PROFILE = { user: { id: "auth-user-1" }, profileId: "profile-1" };
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => MOCK_PROFILE),
  requireAccountActive: vi.fn(async () => MOCK_PROFILE),
}));

let mockClient: { rpc: ReturnType<typeof vi.fn>; from: ReturnType<typeof vi.fn> };
let mockSvc: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => mockClient) }));
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => mockSvc),
  serviceClientUntyped: vi.fn(() => mockSvc),
}));

// A vi.fn is both callable and exposes mock assertions; type it loosely so the
// hoisted mock factory can call it before beforeEach assigns the real impl.
const paystackInit = vi.fn(async (_params: unknown) => ({ success: true, authorizationUrl: "https://paystack/xxx", reference: "ref-1" }));
vi.mock("@/lib/paystack/server", () => ({
  initializeTransaction: (...a: [unknown]) => paystackInit(...a),
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })) }));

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
  paystackInit.mockReset();
  paystackInit.mockResolvedValue({ success: true, authorizationUrl: "https://paystack/xxx", reference: "ref-1" });
});

function jsonBody(r: Response) { return r.json() as Promise<{ data?: unknown; meta?: unknown; error: { code: string; message: string; correlationId: string; details?: unknown } }>; }

const CASE_ID = "00000000-0000-4000-8000-000000000010";
const PARAMS = (id = CASE_ID) => ({ params: Promise.resolve({ id }) }) as never;

// ===========================================================================
// M-A4: reject — pending case must be rejected at the route boundary
// ===========================================================================
describe("M-A4: POST /api/v1/admin/verification/cases/[id]/reject", () => {
  const REQ = (reason = "Invalid documents") => new Request(`http://localhost/api/v1/admin/verification/cases/${CASE_ID}/reject`, { method: "POST", body: JSON.stringify({ reason }) }) as unknown as Request;

  it("a pending case returns 409 conflict with a 'start review first' instruction", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/reject/route");
    // typed client: case lookup returns a pending case.
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "pending", entity_type: "student" }, error: null }]);
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(409);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("conflict");
    expect(body.error.message).toMatch(/under review/i);
    expect(body.error.message).toMatch(/start review/i);
  });

  it("a pending case does NOT insert a decision row (no partial state)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/reject/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "pending", entity_type: "student" }, error: null }]);
    await POST(REQ(), PARAMS());
    // The service client (used for the decision insert) must not have been
    // reached — the conflict returns before any service-role write.
    expect(mockSvc.from).not.toHaveBeenCalled();
  });

  it("start-review (under_review) followed by reject succeeds (200)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/reject/route");
    // typed client: case lookup returns an under_review case.
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "under_review", entity_type: "student" }, error: null }]);
    // service client: (1) decision insert ok, (2) case-status update ok,
    // (3) profile-status update ok. Audit RPC ok.
    fromSeq(mockSvc, [
      { data: null, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toMatchObject({ decided: true, decision: "rejected", status: "rejected" });
  });

  it("a DB transition failure (under_review -> bogus) is not reported as success", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/reject/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "under_review", entity_type: "student" }, error: null }]);
    // decision insert ok, but case-status update fails (simulates a DB trigger
    // rejection that slips past the route guard).
    fromSeq(mockSvc, [
      { data: null, error: null },
      { data: null, error: { code: "PGRST", message: "Invalid transition leak" } },
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/case status could not be updated/);
    expect(JSON.stringify(body)).not.toContain("Invalid transition leak");
  });

  it("an already-decided case (approved/rejected/expired) returns 409 conflict", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/reject/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "approved", entity_type: "student" }, error: null }]);
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(409);
    expect((await jsonBody(r)).error.message).toMatch(/approved/);
  });
});

// ===========================================================================
// M-A4: request-correction — same boundary behavior
// ===========================================================================
describe("M-A4: POST /api/v1/admin/verification/cases/[id]/request-correction", () => {
  const REQ = (reason = "Documents unclear") => new Request(`http://localhost/api/v1/admin/verification/cases/${CASE_ID}/request-correction`, { method: "POST", body: JSON.stringify({ reason }) }) as unknown as Request;

  it("a pending case returns 409 conflict with a 'start review first' instruction", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/request-correction/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "pending", entity_type: "student" }, error: null }]);
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(409);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("conflict");
    expect(body.error.message).toMatch(/under review/i);
    expect(body.error.message).toMatch(/start review/i);
  });

  it("a pending case does NOT insert a decision row", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/request-correction/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "pending", entity_type: "student" }, error: null }]);
    await POST(REQ(), PARAMS());
    expect(mockSvc.from).not.toHaveBeenCalled();
  });

  it("start-review (under_review) followed by request-correction succeeds (200)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/request-correction/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "under_review", entity_type: "student" }, error: null }]);
    fromSeq(mockSvc, [
      { data: null, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toMatchObject({ decided: true, decision: "resubmission_required", status: "resubmission_required" });
  });
});

// ===========================================================================
// M-A4: approve flow remains valid (regression guard)
// ===========================================================================
describe("M-A4: POST /api/v1/admin/verification/cases/[id]/approve (unchanged, still valid)", () => {
  const REQ = (reason = "Verified") => new Request(`http://localhost/api/v1/admin/verification/cases/${CASE_ID}/approve`, { method: "POST", body: JSON.stringify({ reason }) }) as unknown as Request;
  it("an under_review case approves successfully (200)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/approve/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "under_review", entity_type: "student" }, error: null }]);
    fromSeq(mockSvc, [
      { data: null, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    mockSvc.rpc = vi.fn(async () => ({ data: "audit-id", error: null }));
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toMatchObject({ decided: true, decision: "approved", status: "approved" });
  });
  it("a pending case returns 409 (approve already required under_review before Batch 3.1)", async () => {
    const { POST } = await import("@/app/api/v1/admin/verification/cases/[id]/approve/route");
    fromSeq(mockClient, [{ data: { id: CASE_ID, entity_user_id: "student-1", status: "pending", entity_type: "student" }, error: null }]);
    const r = await POST(REQ(), PARAMS());
    expect(r.status).toBe(409);
  });
});

// ===========================================================================
// M-A5: payment POST — idempotency safeguard + post-init write handling
// ===========================================================================
describe("M-A5: POST /api/v1/student/bookings/[id]/payment", () => {
  const BOOKING_ID = "00000000-0000-4000-8000-000000000020";
  const PAY_REQ = () => new Request(`http://localhost/api/v1/student/bookings/${BOOKING_ID}/payment`, { method: "POST" }) as unknown as Request;
  const PAY_PARAMS = () => ({ params: Promise.resolve({ id: BOOKING_ID }) }) as never;
  const ATTEMPT_ROW = { attempt_id: "pa-1", reference: "ref-1", amount_kobo: 50000, currency: "NGN", student_email: "s@x.com" };

  /** typed client: create_payment_attempt RPC returns the attempt row.
   *  `existingRead` controls the scoped payment_attempts read result. */
  function setupAttempt(existingRead: { data: unknown; error?: unknown }) {
    mockClient.rpc = vi.fn(async () => ({ data: [ATTEMPT_ROW], error: null }));
    let call = 0;
    mockClient.from = vi.fn(() => {
      call++;
      // The only typed-client .from() call is the scoped payment_attempts read.
      const result = call === 1 ? existingRead : { data: null, error: null };
      const c = chain(async () => ({ data: result.data, error: result.error }));
      c.maybeSingle = vi.fn(() => chain(async () => ({ data: result.data, error: result.error }))) as unknown as typeof c.maybeSingle;
      return c;
    }) as typeof mockClient.from;
  }

  it("Paystack init success + all persistence writes succeed → 200 with the contract response", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    // No existing authorization_url → falls through to Paystack init.
    setupAttempt({ data: { paystack_authorization_url: null, status: "initialized" } });
    fromSeq(mockSvc, [
      { data: null, error: null },  // stamp ok
      { data: null, error: null },  // audit insert ok
    ]);
    const r = await POST(PAY_REQ(), PAY_PARAMS());
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    // Contract unchanged: authorization_url + reference + amount_kobo + currency + payment_attempt_id.
    expect(body.data).toMatchObject({ authorization_url: "https://paystack/xxx", reference: "ref-1", amount_kobo: 50000, currency: "NGN", payment_attempt_id: "pa-1" });
    expect(paystackInit).toHaveBeenCalledTimes(1);
  });

  it("retry after an already-stamped attempt returns the existing URL WITHOUT calling Paystack (no duplicate provider transaction)", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    // The scoped read finds an existing authorization_url → short-circuit.
    setupAttempt({ data: { paystack_authorization_url: "https://paystack/existing", status: "pending" } });
    const r = await POST(PAY_REQ(), PAY_PARAMS());
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toMatchObject({ authorization_url: "https://paystack/existing", reference: "ref-1", payment_attempt_id: "pa-1" });
    // CRITICAL: Paystack initializeTransaction must NOT be called on retry when
    // a valid authorization_url already exists.
    expect(paystackInit).not.toHaveBeenCalled();
    // No service-role stamp/audit writes either.
    expect(mockSvc.from).not.toHaveBeenCalled();
  });

  it("a failed payment_attempts stamp after provider init returns 500 (not 200)", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    setupAttempt({ data: { paystack_authorization_url: null, status: "initialized" } });
    fromSeq(mockSvc, [
      { data: null, error: { code: "PGRST", message: "stamp leak" } },  // stamp fails
    ]);
    const r = await POST(PAY_REQ(), PAY_PARAMS());
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/attempt could not be updated/);
    expect(JSON.stringify(body)).not.toContain("stamp leak");
    // Paystack WAS called once (the failed stamp happens after init).
    expect(paystackInit).toHaveBeenCalledTimes(1);
  });

  it("a failed audit insert after provider init + stamp returns 500 (audit not silently lost)", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    setupAttempt({ data: { paystack_authorization_url: null, status: "initialized" } });
    fromSeq(mockSvc, [
      { data: null, error: null },                                        // stamp ok
      { data: null, error: { code: "PGRST", message: "audit leak" } },   // audit insert fails
    ]);
    const r = await POST(PAY_REQ(), PAY_PARAMS());
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toMatch(/audit event could not be recorded/);
  });

  it("a failed scoped read of the existing attempt returns 500 (no silent fall-through to Paystack)", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    setupAttempt({ data: null, error: { code: "PGRST", message: "read leak" } });
    const r = await POST(PAY_REQ(), PAY_PARAMS());
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error.code).toBe("internal_error");
    // Must NOT have called Paystack when the safeguard read itself failed.
    expect(paystackInit).not.toHaveBeenCalled();
  });

  it("response contract is unchanged: keys are exactly authorization_url, reference, amount_kobo, currency, payment_attempt_id", async () => {
    const { POST } = await import("@/app/api/v1/student/bookings/[id]/payment/route");
    setupAttempt({ data: { paystack_authorization_url: null, status: "initialized" } });
    fromSeq(mockSvc, [{ data: null, error: null }, { data: null, error: null }]);
    const r = await POST(PAY_REQ(), PAY_PARAMS());
    const body = await jsonBody(r);
    expect(Object.keys(body.data as object).sort()).toEqual(
      ["amount_kobo", "authorization_url", "currency", "payment_attempt_id", "reference"].sort(),
    );
  });
});
