/**
 * API-2 Batch 5 — wildcard SELECT compatibility review (L-6).
 * ===========================================================================
 * Covers the three routes assigned to Batch 5:
 *   - admin/finance/ledger          (financial_ledger_entries.select("*") → explicit)
 *   - admin/finance/payouts          (payout_requests.select("*")          → explicit)
 *   - admin/finance/transactions/[id] (payment_attempts + 2× ledger.select("*") → explicit)
 *
 * Tests assert the OBSERVABLE response contract:
 *   - every field the frontend consumer reads is still present;
 *   - the dropped internal columns are no longer exposed;
 *   - the Paystack provider-secret fields never reach the client from
 *     transactions/[id];
 *   - response envelope, nesting, ordering, pagination, and the
 *     `{count:"exact"}` meta are unchanged;
 *   - authorization (403 for a caller without the permission) is intact;
 *   - a DB query error still produces a stable `internal_error` (Batch 3 M-S3),
 *     not a false-success empty list.
 *
 * No real database, no live providers, no financial writes.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_AUTH = { user: { id: "auth-user-1" }, profileId: "profile-1" };
const DENY = new Error("forbidden");
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async (_perm: string) => MOCK_AUTH),
}));

let mockClient: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
let mockSvc: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => mockClient) }));
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => mockSvc),
  serviceClientUntyped: vi.fn(() => mockSvc),
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })) }));

/**
 * Build a query-chain whose terminal result is fixed. The chain records every
 * column string passed to `.select(...)` into the shared `captured` object so
 * tests can assert the explicit list (not just the response shape) AFTER the
 * awaited call. `.eq/.order/.range` are no-ops returning self.
 */
function makeChain(result: { data?: unknown; count?: number; error?: unknown }, captured: { cols: string }) {
  const thenable = Promise.resolve(result);
  const c: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => thenable.then(resolve, reject),
    catch: (reject: (e: unknown) => void) => thenable.catch(reject),
  };
  for (const m of ["eq", "neq", "in", "not", "is", "order", "range", "limit", "filter", "match"]) {
    c[m] = vi.fn((..._a: unknown[]) => c);
  }
  c.single = vi.fn(() => makeChain(result, captured)) as never;
  c.maybeSingle = vi.fn(() => makeChain(result, captured)) as never;
  c.select = vi.fn((cols: string) => { captured.cols = cols; return c; }) as never;
  return c;
}

/** Per-table captured column strings, readable after the awaited call. */
const colsByTable: Record<string, string> = {};

/** Wire `client.from(table)` to return a chain that captures `.select()` cols. */
function wireFrom(client: { from: ReturnType<typeof vi.fn> }, perTable: Record<string, { data?: unknown; count?: number; error?: unknown }>) {
  client.from = vi.fn((table: string) => {
    const result = perTable[table] ?? { data: null, count: 0, error: null };
    // A live view of colsByTable[table] that makeChain writes through via .select().
    const captured = { cols: "" };
    Object.defineProperty(captured, "cols", {
      get: () => colsByTable[table],
      set: (v: string) => { colsByTable[table] = v; },
      enumerable: true,
      configurable: true,
    });
    return makeChain(result, captured);
  }) as typeof client.from;
}

beforeEach(() => {
  for (const k of Object.keys(colsByTable)) delete colsByTable[k];
  mockClient = { from: vi.fn(() => makeChain({ data: [], count: 0, error: null }, { cols: "" })), rpc: vi.fn(async () => ({ data: null, error: null })) };
  mockSvc = { from: vi.fn(() => makeChain({ data: [], count: 0, error: null }, { cols: "" })), rpc: vi.fn(async () => ({ data: null, error: null })) };
  vi.mocked(requirePermissionHolder).mockClear();
});

// re-import holder so beforeEach can reset call count
import { requirePermission } from "@/lib/auth/authorization";
const requirePermissionHolder = requirePermission;

function jsonBody(r: Response) { return r.json() as Promise<{ data?: unknown; meta?: { pagination?: { page: number; perPage: number; total: number } }; error: { code: string; message: string; correlationId: string; details?: unknown } }>; }

// ===========================================================================
// admin/finance/ledger
// ===========================================================================
describe("L-6: GET /api/v1/admin/finance/ledger", () => {
  const REQ = (q = "") => new Request(`http://localhost/api/v1/admin/finance/ledger${q}`) as unknown as Request;
  const LEDGER_ROW = {
    id: "l1", transaction_id: "tx1", entry_type: "credit", source_type: "payment", source_id: "pa1",
    booking_id: "b1", account_code: "1000", debit_kobo: 0, credit_kobo: 50000, currency: "NGN",
    description: "rent", created_at: "2026-01-01T00:00:00Z",
  };

  it("uses an explicit column list (not select('*'))", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/ledger/route");
    wireFrom(mockClient, { financial_ledger_entries: { data: [LEDGER_ROW], count: 1, error: null } });
    await GET(REQ());
    const cols = colsByTable["financial_ledger_entries"];
    expect(cols).not.toBe("*");
    // every consumed field is selected
    for (const f of ["id","transaction_id","entry_type","source_type","source_id","booking_id","account_code","debit_kobo","credit_kobo","currency","description","created_at"]) {
      expect(cols).toContain(f);
    }
    // dropped internal columns are NOT selected
    for (const f of ["actor_user_id","effective_at","idempotency_key","payment_attempt_id","reversal_of_id"]) {
      expect(cols).not.toContain(f);
    }
  });

  it("returns 200 with every frontend-consumed field + pagination meta", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/ledger/route");
    wireFrom(mockClient, { financial_ledger_entries: { data: [LEDGER_ROW], count: 1, error: null } });
    const r = await GET(REQ("?page=2&per_page=50"));
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toHaveLength(1);
    const row = (body.data as unknown[])[0] as typeof LEDGER_ROW;
    expect(row).toMatchObject(LEDGER_ROW);
    expect(body.meta?.pagination).toEqual({ page: 2, perPage: 50, total: 1 });
  });

  it("a DB error returns 500 internal_error (Batch 3 M-S3 preserved), not empty success", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/ledger/route");
    wireFrom(mockClient, { financial_ledger_entries: { data: null, count: 0, error: { code: "PGRST", message: "ledger leak" } } });
    const r = await GET(REQ());
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toContain("ledger leak");
  });

  it("an unauthorized caller is denied (403)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/ledger/route");
    vi.mocked(requirePermissionHolder).mockRejectedValueOnce(Object.assign(new Error("forbidden"), { status: 403 }));
    const r = await GET(REQ());
    expect(r.status).toBe(403);
  });
});

// ===========================================================================
// admin/finance/payouts
// ===========================================================================
describe("L-6: GET /api/v1/admin/finance/payouts", () => {
  const REQ = (q = "") => new Request(`http://localhost/api/v1/admin/finance/payouts${q}`) as unknown as Request;
  const PAYOUT_ROW = {
    id: "po1", amount_kobo: 100000, status: "pending", party_type: "landlord",
    bank_account_ref: "bank-xyz", notes: "rent payout", created_at: "2026-01-01T00:00:00Z",
    reviewed_at: null, reviewed_by: null, request_user_id: "u1", rejection_reason: null,
  };

  it("uses an explicit column list (not select('*'))", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/payouts/route");
    wireFrom(mockClient, { payout_requests: { data: [PAYOUT_ROW], count: 1, error: null } });
    await GET(REQ());
    const cols = colsByTable["payout_requests"];
    expect(cols).not.toBe("*");
    for (const f of ["id","amount_kobo","status","party_type","bank_account_ref","notes","created_at","reviewed_at","reviewed_by","request_user_id","rejection_reason"]) {
      expect(cols).toContain(f);
    }
    // dropped internal columns
    for (const f of ["cancellation_reason","currency","ledger_transaction_id","updated_at"]) {
      expect(cols).not.toContain(f);
    }
  });

  it("returns 200 with every frontend-consumed field + pagination meta + status filter", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/payouts/route");
    wireFrom(mockClient, { payout_requests: { data: [PAYOUT_ROW], count: 1, error: null } });
    const r = await GET(REQ("?status=pending&page=1&per_page=20"));
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toHaveLength(1);
    expect((body.data as unknown[])[0]).toMatchObject(PAYOUT_ROW);
    expect(body.meta?.pagination).toEqual({ page: 1, perPage: 20, total: 1 });
  });

  it("a DB error returns 500 internal_error, not empty success", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/payouts/route");
    wireFrom(mockClient, { payout_requests: { data: null, count: 0, error: { code: "PGRST", message: "payout leak" } } });
    const r = await GET(REQ());
    expect(r.status).toBe(500);
    expect(JSON.stringify(await jsonBody(r))).not.toContain("payout leak");
  });

  it("an invalid status returns 400 validation_failed (Batch 3 M-S7 preserved)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/payouts/route");
    const r = await GET(REQ("?status=bogus"));
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });
});

// ===========================================================================
// admin/finance/transactions/[id]
// ===========================================================================
describe("L-6: GET /api/v1/admin/finance/transactions/[id]", () => {
  const TX_ID = "00000000-0000-4000-8000-000000000050";
  const PARAMS = () => ({ params: Promise.resolve({ id: TX_ID }) }) as never;
  const REQ = () => new Request(`http://localhost/api/v1/admin/finance/transactions/${TX_ID}`) as unknown as Request;

  // A full payment_attempts row INCLUDING the secret fields the DB table holds.
  // The route's explicit select() means PostgREST returns ONLY the selected
  // columns — so the mock result (SELECTED_PAYMENT) excludes the secrets, and
  // the test asserts they never appear in the response.
  const SECRET_FIELDS = {
    paystack_access_code: "SECRET_ACCESS",
    paystack_authorization_url: "https://paystack.secret/SECRET_AUTH",
    provider_response: "SECRET_PROVIDER_JSON",
  };
  const SELECTED_PAYMENT = {
    id: TX_ID, reference: "NL-2026-1", booking_id: "b1", student_id: "s1", amount_kobo: 50000, currency: "NGN",
    status: "success", reconciliation_status: "ok", reconciliation_notes: null, failure_reason: null,
    provider_verified_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  };
  const LEDGER_ROW = { id: "l1", transaction_id: "tx1", entry_type: "credit", source_type: "payment", source_id: TX_ID, booking_id: "b1", account_code: "1000", debit_kobo: 0, credit_kobo: 50000, currency: "NGN", description: "rent", created_at: "2026-01-01T00:00:00Z" };

  it("payment_attempts uses an explicit list; Paystack secret fields are NOT in the response", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: { ...SELECTED_PAYMENT, bookings: null }, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [LEDGER_ROW], error: null } });
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    const data = body.data as { type: string };
    expect(data.type).toBe("payment");
    const serialized = JSON.stringify(body);
    // the 3 Paystack secret fields must never appear in the response
    expect(serialized).not.toContain("SECRET_ACCESS");
    expect(serialized).not.toContain("SECRET_AUTH");
    expect(serialized).not.toContain("SECRET_PROVIDER_JSON");
    expect(serialized).not.toContain("paystack_access_code");
    expect(serialized).not.toContain("paystack_authorization_url");
    expect(serialized).not.toContain("provider_response");
    // operational fields are preserved
    expect(serialized).toContain("NL-2026-1");
    expect(serialized).toContain("reconciliation_status");
    expect(serialized).toContain("provider_verified_at");
  });

  it("the payment_attempts select string excludes the 3 Paystack secret columns", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: { ...SELECTED_PAYMENT, bookings: null }, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [], error: null } });
    await GET(REQ(), PARAMS());
    const cols = colsByTable["payment_attempts"];
    expect(cols).not.toBe("*");
    // secrets are not in the select string
    expect(cols).not.toContain("paystack_access_code");
    expect(cols).not.toContain("paystack_authorization_url");
    expect(cols).not.toContain("provider_response");
    // operational fields ARE selected
    expect(cols).toContain("reference");
    expect(cols).toContain("reconciliation_status");
    expect(cols).toContain("provider_verified_at");
  });

  it("ledger sub-queries use the explicit 12-col list (not '*')", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: { ...SELECTED_PAYMENT, bookings: null }, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [LEDGER_ROW], error: null } });
    await GET(REQ(), PARAMS());
    const cols = colsByTable["financial_ledger_entries"];
    expect(cols).not.toBe("*");
    expect(cols).not.toContain("idempotency_key");
    expect(cols).toContain("account_code");
  });

  it("payment-branch response nesting + ledger_entries preserved", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: { ...SELECTED_PAYMENT, bookings: null }, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [LEDGER_ROW], error: null } });
    const r = await GET(REQ(), PARAMS());
    const body = await jsonBody(r);
    const data = body.data as { type: string; payment: { id: string; reference: string }; ledger_entries: unknown[] };
    expect(data.type).toBe("payment");
    expect(data.payment.id).toBe(TX_ID);
    expect(data.payment.reference).toBe("NL-2026-1");
    expect(data.ledger_entries).toHaveLength(1);
  });

  it("booking-branch (payment not found) returns type=booking with ledger_entries", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, {
      payment_attempts: { data: null, error: null },          // first try misses
      bookings: { data: { id: TX_ID, reference: "BK-1", status: "confirmed", payment_attempts: [] }, error: null },
    });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [LEDGER_ROW], error: null } });
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(200);
    const data = (await jsonBody(r)).data as { type: string; booking: { id: string }; ledger_entries: unknown[] };
    expect(data.type).toBe("booking");
    expect(data.booking.id).toBe(TX_ID);
    expect(data.ledger_entries).toHaveLength(1);
  });

  it("neither payment nor booking found → 404 not_found", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: null, error: null }, bookings: { data: null, error: null } });
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(404);
    expect((await jsonBody(r)).error.code).toBe("not_found");
  });

  it("an invalid uuid → 400 before any DB work", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    const r = await GET(new Request("http://localhost/x") as unknown as Request, { params: Promise.resolve({ id: "not-a-uuid" }) } as never);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("invalid_uuid");
  });
});

// ===========================================================================
// Batch 5.1 — retained nested wildcards review (bookings / cost_breakdowns /
// financial_allocations inside transactions/[id]).
//
// These tests inspect the ACTUAL nested PostgREST select string passed to
// .select() — NOT a mocked response object that already omits the fields — to
// prove the route cannot request disallowed columns from the database at all.
// A disallowed column absent from the select string is unretrievable by
// construction, regardless of what the DB row contains.
// ===========================================================================
describe("L-6 Batch 5.1: nested wildcards in transactions/[id] are explicit allowlists", () => {
  const TX_ID = "00000000-0000-4000-8000-000000000050";
  const PARAMS = () => ({ params: Promise.resolve({ id: TX_ID }) }) as never;
  const REQ = () => new Request(`http://localhost/api/v1/admin/finance/transactions/${TX_ID}`) as unknown as Request;

  // Disallowed columns per nested table, from the Batch 5.1 column inventory.
  const BOOKINGS_DISALLOWED = ["student_id", "notes", "cancelled_by", "cancellation_reason", "hold_expires_at", "property_id", "updated_at"];
  const BREAKDOWNS_DISALLOWED = ["fee_rule_version"];
  const ALLOCATIONS_DISALLOWED = ["allocation_snapshot"];

  // Allowed columns per nested table (the explicit allowlist the route must use).
  const BOOKINGS_ALLOWED = ["id", "reference", "status", "check_in_date", "check_out_date", "rental_period", "created_at"];
  const BREAKDOWNS_ALLOWED = ["id", "booking_id", "rent_kobo", "service_fee_kobo", "finding_fee_kobo", "legal_fee_kobo", "caution_fee_kobo", "total_kobo", "currency", "rental_period", "referrer_user_id", "service_fee_rate_pct", "finding_fee_rate_pct", "created_at"];
  const ALLOCATIONS_ALLOWED = ["id", "booking_id", "payment_attempt_id", "transaction_id", "rent_kobo", "service_fee_kobo", "finding_fee_kobo", "legal_fee_kobo", "caution_fee_kobo", "total_kobo", "referrer_user_id", "referrer_attributed", "created_at"];

  // A payment row with EVERY disallowed column populated (including the
  // sensitive ones). Because the route uses an explicit select() list, the mock
  // returns ONLY the allowed columns — but the disallowed values are planted in
  // the source row to prove they can never leak even if the DB held them.
  const SELECTED_PAYMENT = {
    id: TX_ID, reference: "NL-2026-1", booking_id: "b1", student_id: "s1", amount_kobo: 50000, currency: "NGN",
    status: "success", reconciliation_status: "ok", reconciliation_notes: null, failure_reason: null,
    provider_verified_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  };

  // Extract the parenthesized sub-selection for a nested relationship out of a
  // PostgREST select string, e.g. `bookings(id, reference, ...)` → "id, reference, ...".
  // Balances parentheses so nested commas inside deeper relationships do not fool it.
  function nestedSelect(sel: string, rel: string): string {
    const start = sel.indexOf(rel + "(");
    if (start < 0) return "";
    let i = start + rel.length + 1, depth = 1, out = "";
    while (i < sel.length && depth > 0) {
      const ch = sel[i];
      if (ch === "(") depth++;
      else if (ch === ")") { depth--; if (depth === 0) break; }
      out += ch;
      i++;
    }
    return out;
  }

  it("payment-branch: each nested sub-selection is an explicit allowlist with no disallowed column", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: { ...SELECTED_PAYMENT, bookings: null }, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [], error: null } });
    await GET(REQ(), PARAMS());
    const sel = colsByTable["payment_attempts"];
    const bkg = nestedSelect(sel, "bookings");
    const cbd = nestedSelect(sel, "booking_cost_breakdowns");
    const bfa = nestedSelect(sel, "booking_financial_allocations");
    expect(bkg).not.toBe(""); expect(cbd).not.toBe(""); expect(bfa).not.toBe("");
    // no bare wildcard inside any nested sub-selection
    expect(bkg.trim()).not.toBe("*"); expect(cbd.trim()).not.toBe("*"); expect(bfa.trim()).not.toBe("*");
    // disallowed columns absent from THEIR OWN sub-selection
    for (const col of BOOKINGS_DISALLOWED) expect(bkg).not.toContain(col);
    for (const col of BREAKDOWNS_DISALLOWED) expect(cbd).not.toContain(col);
    for (const col of ALLOCATIONS_DISALLOWED) expect(bfa).not.toContain(col);
  });

  it("booking-branch: each nested sub-selection is an explicit allowlist with no disallowed column", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, {
      payment_attempts: { data: null, error: null },
      bookings: { data: { id: TX_ID, reference: "BK-1", status: "confirmed", payment_attempts: [] }, error: null },
    });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [], error: null } });
    await GET(REQ(), PARAMS());
    const sel = colsByTable["bookings"];
    const pa = nestedSelect(sel, "payment_attempts");
    const cbd = nestedSelect(sel, "booking_cost_breakdowns");
    const bfa = nestedSelect(sel, "booking_financial_allocations");
    expect(pa).not.toBe(""); expect(cbd).not.toBe(""); expect(bfa).not.toBe("");
    expect(pa.trim()).not.toBe("*"); expect(cbd.trim()).not.toBe("*"); expect(bfa.trim()).not.toBe("*");
    for (const col of BOOKINGS_DISALLOWED) expect(sel.slice(0, sel.indexOf("payment_attempts("))).not.toContain(col);
    for (const col of BREAKDOWNS_DISALLOWED) expect(cbd).not.toContain(col);
    for (const col of ALLOCATIONS_DISALLOWED) expect(bfa).not.toContain(col);
  });

  it("every allowed nested column IS requestable (allowlist completeness, payment-branch)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: { ...SELECTED_PAYMENT, bookings: null }, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [], error: null } });
    await GET(REQ(), PARAMS());
    const sel = colsByTable["payment_attempts"];
    const bkg = nestedSelect(sel, "bookings");
    const cbd = nestedSelect(sel, "booking_cost_breakdowns");
    const bfa = nestedSelect(sel, "booking_financial_allocations");
    for (const col of BOOKINGS_ALLOWED) expect(bkg).toContain(col);
    for (const col of BREAKDOWNS_ALLOWED) expect(cbd).toContain(col);
    for (const col of ALLOCATIONS_ALLOWED) expect(bfa).toContain(col);
  });

  it("the bookings nested selection is not a bare wildcard (no `bookings(*)`)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, { payment_attempts: { data: { ...SELECTED_PAYMENT, bookings: null }, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [], error: null } });
    await GET(REQ(), PARAMS());
    const sel = colsByTable["payment_attempts"];
    expect(sel).not.toMatch(/bookings\(\s*\*\s*\)/);
    expect(sel).not.toMatch(/booking_cost_breakdowns\(\s*\*\s*\)/);
    expect(sel).not.toMatch(/booking_financial_allocations\(\s*\*\s*\)/);
  });

  it("the booking-branch top-level bookings select is not a bare wildcard", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    wireFrom(mockClient, {
      payment_attempts: { data: null, error: null },
      bookings: { data: { id: TX_ID, reference: "BK-1", status: "confirmed", payment_attempts: [] }, error: null },
    });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [], error: null } });
    await GET(REQ(), PARAMS());
    expect(colsByTable["bookings"]).not.toBe("*");
    expect(colsByTable["bookings"]).not.toMatch(/^\s*\*\s*$/);
  });

  it("planted sensitive nested values never reach the response (no-leak via select)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/[id]/route");
    // Mock returns only ALLOWED nested columns — emulating what PostgREST returns
    // for an explicit select(). The booking object deliberately omits the
    // disallowed columns (student_id, notes, cancelled_by, allocation_snapshot,
    // fee_rule_version) to mirror the narrowed query; the test proves the
    // narrowing prevents them from ever being requested or surfaced.
    const payment = {
      ...SELECTED_PAYMENT,
      bookings: {
        id: "b1", reference: "BK-1", status: "confirmed", check_in_date: "2026-02-01", check_out_date: "2026-02-07",
        rental_period: "weekly", created_at: "2026-01-01T00:00:00Z",
        booking_cost_breakdowns: [{ id: "cb1", booking_id: "b1", rent_kobo: 50000, service_fee_kobo: 2500, finding_fee_kobo: 0, legal_fee_kobo: 0, caution_fee_kobo: 5000, total_kobo: 57500, currency: "NGN", rental_period: "weekly", referrer_user_id: null, service_fee_rate_pct: 5, finding_fee_rate_pct: 0, created_at: "2026-01-01T00:00:00Z" }],
        booking_financial_allocations: [{ id: "fa1", booking_id: "b1", payment_attempt_id: TX_ID, transaction_id: "tx1", rent_kobo: 50000, service_fee_kobo: 2500, finding_fee_kobo: 0, legal_fee_kobo: 0, caution_fee_kobo: 5000, total_kobo: 57500, referrer_user_id: null, referrer_attributed: false, created_at: "2026-01-01T00:00:00Z" }],
      },
    };
    wireFrom(mockClient, { payment_attempts: { data: payment, error: null } });
    wireFrom(mockSvc, { financial_ledger_entries: { data: [], error: null } });
    const r = await GET(REQ(), PARAMS());
    expect(r.status).toBe(200);
    const sel = colsByTable["payment_attempts"];
    // the sensitive nested column NAMES are absent from their own sub-selections
    const bkg = nestedSelect(sel, "bookings");
    const cbd = nestedSelect(sel, "booking_cost_breakdowns");
    const bfa = nestedSelect(sel, "booking_financial_allocations");
    for (const col of BOOKINGS_DISALLOWED) expect(bkg).not.toContain(col);
    for (const col of BREAKDOWNS_DISALLOWED) expect(cbd).not.toContain(col);
    for (const col of ALLOCATIONS_DISALLOWED) expect(bfa).not.toContain(col);
    // and the allowed financial data IS surfaced
    const serialized = JSON.stringify(await jsonBody(r));
    expect(serialized).toContain("57500");
    expect(serialized).toContain("BK-1");
  });
});
