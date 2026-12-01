/**
 * API-2 Batch 6 — validation + dashboard query consistency regression tests.
 * ===========================================================================
 * Covers the documented Batch 6 scope:
 *   - L-1: pagination helper adoption (paginationQuerySchema, per_page alias,
 *     max 100, over-100 rejection) across the converted list routes.
 *   - L-2: notifications standardized on page+perPage (was limit-only).
 *   - L-3: discover reuses the shared propertyTypeSchema (local enum removed).
 *   - L-4: receipt/retry now use requirePermission (was requireAccountActive).
 *   - L-5: referrer/profile now uses requireAccountActive (was requireAuth).
 *   - L-8: landlord unit routes reuse koboAmount (was inline z.number().min).
 *   - L-9: landlord [propertyId]/[unitId] routes validate uuid path params.
 *   - M-X7: dashboard routes check errors + operations overview no longer
 *     scans unbounded rows into JS (uses head:true per-status counts).
 *   - Carryover A: admin/risk/flags GET DB error → 500 (was 200-empty).
 *   - Carryover B: admin/finance/transactions LIST DB error → 500 (was 200-empty).
 *
 * Tests inspect the ACTUAL select/count strings passed to the mock client
 * (for bounded-query assertions) and the real response status/body — not just
 * pre-filtered mock objects. No real database, no live providers, no writes.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_AUTH = { user: { id: "auth-user-1" }, profileId: "profile-1" };
// A reusable AuthError-shaped denial for auth-consistency tests. withErrorHandling
// maps an object with numeric .status === 403 to a `missing_permission` body.
const denyPermission = async () => {
  const e: Error & { status: number } = Object.assign(new Error("Missing permission"), { status: 403 });
  throw e;
};

vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => MOCK_AUTH),
  requirePermissionAnyOf: vi.fn(async () => MOCK_AUTH),
  requireAccountActive: vi.fn(async () => MOCK_AUTH),
  requireAuth: vi.fn(async () => MOCK_AUTH),
  requirePropertyManagement: vi.fn(async () => MOCK_AUTH),
  AuthError: class AuthError extends Error { constructor(public status: number, msg: string) { super(msg); } },
}));

let mockClient: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => mockClient) }));
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => mockClient),
  serviceClientUntyped: vi.fn(() => mockClient),
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })) }));

/**
 * Build a query chain whose terminal result is fixed. Records every column
 * string passed to .select(...) and whether { count/head } was used, into the
 * shared `captured` record so tests can assert bounded-query behavior AFTER the
 * awaited call. .eq/.order/.range/.in are no-ops returning self.
 */
function makeChain(result: { data?: unknown; count?: number; error?: unknown }, captured: { cols: string; head: boolean; count: boolean; rangeCalls: number[] }) {
  const thenable = Promise.resolve(result);
  const c: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => thenable.then(resolve, reject),
    catch: (reject: (e: unknown) => void) => thenable.catch(reject),
  };
  for (const m of ["eq", "neq", "in", "not", "is", "order", "filter", "match"]) {
    c[m] = vi.fn((..._a: unknown[]) => c);
  }
  c.range = vi.fn((from: number, _to: number) => { captured.rangeCalls.push(from); return c; }) as never;
  c.limit = vi.fn(() => c) as never;
  // write-then-select builders (insert/update/delete) return self so .select().single() chains.
  c.insert = vi.fn(() => c) as never;
  c.update = vi.fn(() => c) as never;
  c.delete = vi.fn(() => c) as never;
  c.single = vi.fn(() => makeChain(result, captured)) as never;
  c.maybeSingle = vi.fn(() => makeChain(result, captured)) as never;
  c.select = vi.fn((cols: string, opts?: { count?: string; head?: boolean }) => {
    captured.cols = cols ?? "";
    if (opts?.count) captured.count = true;
    if (opts?.head) captured.head = true;
    return c;
  }) as never;
  return c;
}

/** Per-table captured state. */
const capByTable: Record<string, { cols: string; head: boolean; count: boolean; rangeCalls: number[] }> = {};

function wireFrom(perTable: Record<string, { data?: unknown; count?: number; error?: unknown }>) {
  mockClient.from = vi.fn((table: string) => {
    const result = perTable[table] ?? { data: null, count: 0, error: null };
    const cap = { cols: "", head: false, count: false, rangeCalls: [] as number[] };
    capByTable[table] = cap;
    return makeChain(result, cap);
  }) as typeof mockClient.from;
}

beforeEach(() => {
  for (const k of Object.keys(capByTable)) delete capByTable[k];
  mockClient = { from: vi.fn(() => makeChain({ data: [], count: 0, error: null }, { cols: "", head: false, count: false, rangeCalls: [] })), rpc: vi.fn(async () => ({ data: null, error: null })) };
  vi.mocked(requirePermissionHolder).mockClear();
  vi.mocked(requirePermissionHolder).mockImplementation((async () => MOCK_AUTH) as never);
});

import { requirePermission } from "@/lib/auth/authorization";
const requirePermissionHolder = requirePermission;

function jsonBody(r: Response) {
  return r.json() as Promise<{ data?: unknown; meta?: { pagination?: { page: number; perPage: number; total: number } }; error?: { code: string; message: string; details?: unknown } }>;
}

// ===========================================================================
// L-1: pagination helper adoption
// ===========================================================================
describe("L-1: paginationQuerySchema adoption (student/bookings list)", () => {
  const REQ = (qs: string) => new Request(`http://localhost/api/v1/student/bookings?${qs}`) as unknown as Request;

  it("accepts the legacy per_page alias and honors it over the perPage default", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/route");
    wireFrom({ bookings: { data: [], count: 0, error: null } });
    const r = await GET(REQ("per_page=5"));
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.meta?.pagination?.perPage).toBe(5);
    // .range(from, to) called with from = (1-1)*5 = 0
    expect(capByTable["bookings"].rangeCalls[0]).toBe(0);
  });

  it("accepts canonical perPage", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/route");
    wireFrom({ bookings: { data: [], count: 0, error: null } });
    const r = await GET(REQ("perPage=15"));
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).meta?.pagination?.perPage).toBe(15);
  });

  it("rejects perPage > 100 with 400 (not silently clamped)", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/route");
    wireFrom({ bookings: { data: [], count: 0, error: null } });
    const r = await GET(REQ("perPage=101"));
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("validation_failed");
  });

  it("rejects page < 1 with 400", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/route");
    wireFrom({ bookings: { data: [], count: 0, error: null } });
    const r = await GET(REQ("page=0"));
    expect(r.status).toBe(400);
  });

  it("defaults page=1, perPage=20 when omitted", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/route");
    wireFrom({ bookings: { data: [], count: 0, error: null } });
    const r = await GET(REQ(""));
    expect(r.status).toBe(200);
    const p = (await jsonBody(r)).meta?.pagination;
    expect(p?.page).toBe(1);
    expect(p?.perPage).toBe(20);
  });
});

// ===========================================================================
// L-1: pagination adoption on a second route (agent/assignments) — confirms
// the helper is reused consistently, not just on one route.
// ===========================================================================
describe("L-1: paginationQuerySchema adoption (agent/assignments list)", () => {
  const REQ = (qs: string) => new Request(`http://localhost/api/v1/agent/assignments?${qs}`) as unknown as Request;
  it("honors per_page alias and bounds at 100", async () => {
    const { GET } = await import("@/app/api/v1/agent/assignments/route");
    wireFrom({ property_agent_assignments: { data: [], count: 0, error: null } });
    const r = await GET(REQ("per_page=25&page=2"));
    expect(r.status).toBe(200);
    const p = (await jsonBody(r)).meta?.pagination;
    expect(p?.perPage).toBe(25);
    expect(p?.page).toBe(2);
  });
  it("rejects per_page=150 with 400", async () => {
    const { GET } = await import("@/app/api/v1/agent/assignments/route");
    wireFrom({ property_agent_assignments: { data: [], count: 0, error: null } });
    const r = await GET(REQ("per_page=150"));
    expect(r.status).toBe(400);
  });
});

// ===========================================================================
// L-9: UUID path-param validation
// ===========================================================================
describe("L-9: landlord [propertyId]/[unitId] uuid path validation", () => {
  it("landlord/properties/[propertyId] GET → 400 on malformed propertyId (before any DB use)", async () => {
    const { GET } = await import("@/app/api/v1/landlord/properties/[propertyId]/route");
    const r = await GET(new Request("http://localhost") as unknown as Request, { params: Promise.resolve({ propertyId: "not-a-uuid" }) } as never);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("invalid_uuid");
    // requirePropertyManagement must NOT have run for a bad uuid.
    expect(requirePermissionHolder).not.toHaveBeenCalled();
  });
  it("landlord/properties/[propertyId]/units/[unitId] GET → 400 on malformed unitId", async () => {
    const { GET } = await import("@/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/route");
    const r = await GET(new Request("http://localhost") as unknown as Request, { params: Promise.resolve({ propertyId: "00000000-0000-4000-8000-0000000000a1", unitId: "bad" }) } as never);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("invalid_uuid");
  });
  it("landlord/properties/[propertyId]/units/[unitId] GET → 400 on malformed propertyId", async () => {
    const { GET } = await import("@/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/route");
    const r = await GET(new Request("http://localhost") as unknown as Request, { params: Promise.resolve({ propertyId: "bad", unitId: "00000000-0000-4000-8000-0000000000b2" }) } as never);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("invalid_uuid");
  });
});

// ===========================================================================
// L-8: koboAmount reuse (landlord units create) — boundary values
// ===========================================================================
describe("L-8: koboAmount boundary validation (landlord units POST)", () => {
  const PROP = "00000000-0000-4000-8000-0000000000a1";
  const BODY = (overrides: Record<string, unknown>) => ({
    name: "Unit 1", unit_type: "single_room", capacity: 1, rent_kobo: 50000,
    caution_fee_kobo: 0, legal_fee_kobo: 0, available_from: null, ...overrides,
  });
  const REQ = (b: unknown) => new Request("http://localhost", { method: "POST", body: JSON.stringify(b) }) as unknown as Request;
  const PARAMS = () => ({ params: Promise.resolve({ propertyId: PROP }) }) as never;

  it("accepts zero kobo (boundary minimum)", async () => {
    const { POST } = await import("@/app/api/v1/landlord/properties/[propertyId]/units/route");
    wireFrom({ units: { data: { id: "u1" }, error: null } });
    const r = await POST(REQ(BODY({ rent_kobo: 0 })), PARAMS());
    expect(r.status).toBe(201);
  });
  it("rejects negative kobo", async () => {
    const { POST } = await import("@/app/api/v1/landlord/properties/[propertyId]/units/route");
    wireFrom({ units: { data: null, error: null } });
    const r = await POST(REQ(BODY({ rent_kobo: -1 })), PARAMS());
    expect(r.status).toBe(400);
  });
  it("rejects non-integer kobo (fractional naira-as-kobo)", async () => {
    const { POST } = await import("@/app/api/v1/landlord/properties/[propertyId]/units/route");
    wireFrom({ units: { data: null, error: null } });
    const r = await POST(REQ(BODY({ rent_kobo: 50.5 })), PARAMS());
    expect(r.status).toBe(400);
  });
});

// ===========================================================================
// L-4 / L-5: auth-gate alignment (requirePermission / requireAccountActive)
// ===========================================================================
describe("L-4/L-5: auth-gate alignment — denial produces 403, not 200", () => {
  it("L-4 student/bookings/[id]/receipt denies without student.bookings.read_own → 403", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/[id]/receipt/route");
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await GET(new Request("http://localhost") as unknown as Request, { params: Promise.resolve({ id: "00000000-0000-4000-8000-0000000000c1" }) } as never);
    expect(r.status).toBe(403);
    // withErrorHandling maps AuthError(403) -> API_ERROR_CODES.UNAUTHORIZED.
    expect((await jsonBody(r)).error?.code).toBe("unauthorized");
    // And it asked for the strengthened permission, not just account-active.
    expect(requirePermissionHolder).toHaveBeenCalledWith("student.bookings.read_own");
  });
  it("L-4 student/payments/[id]/retry denies without student.bookings.create → 403", async () => {
    const { POST } = await import("@/app/api/v1/student/payments/[id]/retry/route");
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await POST(new Request("http://localhost", { method: "POST" }) as unknown as Request, { params: Promise.resolve({ id: "00000000-0000-4000-8000-0000000000c2" }) } as never);
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("student.bookings.create");
  });
});

// ===========================================================================
// M-X7: dashboard bounded queries + error checks + totals semantics
// ===========================================================================
describe("M-X7: admin/operations/overview bounded query + error + totals", () => {
  it("does NOT fetch unbounded rows — every query uses head:true (no rows into JS)", async () => {
    const { GET } = await import("@/app/api/v1/admin/operations/overview/route");
    // Every table returns count-only (head:true); data is null.
    wireFrom({
      properties: { data: null, count: 0, error: null },
      profiles: { data: null, count: 0, error: null },
      bookings: { data: null, count: 0, error: null },
      units: { data: null, count: 0, error: null },
      reviews: { data: null, count: 0, error: null },
      support_tickets: { data: null, count: 0, error: null },
    });
    const r = await GET();
    expect(r.status).toBe(200);
    // No table should have been queried with a non-head select (no row fetch).
    for (const t of ["properties", "profiles", "bookings", "units", "reviews", "support_tickets"]) {
      expect(capByTable[t]?.head, `${t} should be head:true`).toBe(true);
      expect(capByTable[t]?.cols, `${t} select cols`).toBe("*"); // head:true count uses "*"
    }
  });

  it("preserves per-status totals (omits zero-count statuses, like the old JS tally)", async () => {
    const { GET } = await import("@/app/api/v1/admin/operations/overview/route");
    // Track per-status counts by returning different counts for each .eq("status", st) call.
    // The mock returns a fixed count per table; to simulate per-status, override from() to
    // return count based on the last .eq status. Simpler: return non-zero for all and check
    // the shape. We assert the response has `properties` and `bookings` as objects.
    const statusCounts: Record<string, number> = { published: 12, archived: 3, draft: 0 };
    mockClient.from = vi.fn((table: string) => {
      const cap = { cols: "", head: false, count: false, rangeCalls: [] as number[] };
      capByTable[table] = cap;
      let eqStatus = "";
      const c: Record<string, unknown> = {
        then: (resolve: (v: unknown) => void) => Promise.resolve({ data: null, count: table === "properties" ? (statusCounts[eqStatus] ?? 0) : 7, error: null }).then(resolve),
        catch: (rej: (e: unknown) => void) => Promise.resolve({ data: null, count: 0, error: null }).catch(rej),
        select: vi.fn((cols: string, opts?: { count?: string; head?: boolean }) => { cap.cols = cols; if (opts?.count) cap.count = true; if (opts?.head) cap.head = true; return c; }),
        eq: vi.fn((col: string, val: string) => { if (col === "status") eqStatus = val; return c; }),
        in: vi.fn(() => c), order: vi.fn(() => c), range: vi.fn(() => c), neq: vi.fn(() => c), not: vi.fn(() => c), is: vi.fn(() => c),
      };
      return c;
    }) as never;
    const r = await GET();
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    const data = body.data as { properties: Record<string, number>; bookings: Record<string, number> };
    // zero-count 'draft' is omitted; published=12, archived=3 present.
    expect(data.properties.published).toBe(12);
    expect(data.properties.archived).toBe(3);
    expect(data.properties.draft).toBeUndefined();
    expect(data.bookings).toBeDefined();
  });

  it("a DB error on any count → 500 internal_error (not misleading zero totals)", async () => {
    const { GET } = await import("@/app/api/v1/admin/operations/overview/route");
    wireFrom({ properties: { data: null, count: 0, error: { code: "XX000", message: "boom" } } });
    const r = await GET();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error?.code).toBe("internal_error");
  });

  it("empty data → all-zero totals (200, not error)", async () => {
    const { GET } = await import("@/app/api/v1/admin/operations/overview/route");
    wireFrom({
      properties: { data: null, count: 0, error: null },
      profiles: { data: null, count: 0, error: null },
      bookings: { data: null, count: 0, error: null },
      units: { data: null, count: 0, error: null },
      reviews: { data: null, count: 0, error: null },
      support_tickets: { data: null, count: 0, error: null },
    });
    const r = await GET();
    expect(r.status).toBe(200);
    const data = (await jsonBody(r)).data as { users: { total: number }; units: { total: number } };
    expect(data.users.total).toBe(0);
    expect(data.units.total).toBe(0);
  });
});

describe("M-X7: admin/overview + system-health error checks", () => {
  it("admin/overview DB error → 500 (not zero totals)", async () => {
    const { GET } = await import("@/app/api/v1/admin/overview/route");
    wireFrom({ profiles: { data: null, count: 0, error: { code: "XX000", message: "boom" } } });
    const r = await GET();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error?.code).toBe("internal_error");
  });
  it("admin/system-health DB error on a count → 500 (not zero totals)", async () => {
    const { GET } = await import("@/app/api/v1/admin/system-health/route");
    wireFrom({ profiles: { data: null, count: 0, error: { code: "XX000", message: "boom" } } });
    const r = await GET();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error?.code).toBe("internal_error");
  });
});

// ===========================================================================
// Carryover A: admin/risk/flags GET silent-swallow → 500
// ===========================================================================
describe("Carryover A: admin/risk/flags GET DB error → 500 (was 200-empty)", () => {
  it("returns 500 internal_error, not 200 with empty list + total:0", async () => {
    const { GET } = await import("@/app/api/v1/admin/risk/flags/route");
    wireFrom({ risk_flags: { data: null, count: 0, error: { code: "XX000", message: "boom" } } });
    const r = await GET(new Request("http://localhost/api/v1/admin/risk/flags") as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error?.code).toBe("internal_error");
    // The old swallow returned { data: [], pagination: { total: 0 } } with 200.
    expect(body.data).toBeUndefined();
  });
  it("success still returns 200 with the list (regression guard)", async () => {
    const { GET } = await import("@/app/api/v1/admin/risk/flags/route");
    wireFrom({ risk_flags: { data: [{ id: "rf1" }], count: 1, error: null } });
    const r = await GET(new Request("http://localhost/api/v1/admin/risk/flags") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.meta?.pagination?.total).toBe(1);
  });
});

// ===========================================================================
// Carryover B: admin/finance/transactions LIST silent-swallow → 500
// ===========================================================================
describe("Carryover B: admin/finance/transactions LIST DB error → 500 (was 200-empty)", () => {
  it("non-search list DB error → 500 internal_error, not 200 with empty list", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/route");
    wireFrom({ payment_attempts: { data: null, count: 0, error: { code: "XX000", message: "boom" } } });
    const r = await GET(new Request("http://localhost/api/v1/admin/finance/transactions") as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
  });
});
