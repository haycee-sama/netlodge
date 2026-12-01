/**
 * API-2 Final Consistency Remediation — query-error path regression tests.
 * ===========================================================================
 * Covers the eight remaining unchecked / silent-swallow query paths closed by
 * the final consistency remediation (the follow-up to the API-2 acceptance
 * audit). For each path:
 *   - a DB error returns 500 `internal_error` (not a 200 empty list);
 *   - the response does NOT expose the raw DB/PostgREST message;
 *   - the underlying error is logged server-side (where the route logs);
 *   - a successful query returning zero rows still returns a legitimate 200
 *     empty success (regression guard against over-eager erroring);
 *   - existing authorization remains unchanged (denial → 403).
 *
 * Conventions mirror `api2_batch6_consistency.test.ts` exactly (same mocks,
 * `wireFrom`/`makeChain`/`capByTable`/`jsonBody` helpers). No real database,
 * no live providers, no writes.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_AUTH = { user: { id: "auth-user-1" }, profileId: "profile-1" };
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
 * Build a query chain whose terminal result is fixed. Records the column
 * string passed to .select(...) into the shared `captured` record so tests can
 * assert bounded-query behavior AFTER the awaited call. .eq/.order/.range/.in
 * are no-ops returning self. `.limit` returns self.
 */
function makeChain(result: { data?: unknown; count?: number; error?: unknown }, captured: { cols: string; head: boolean; count: boolean; rangeCalls: number[] }) {
  const thenable = Promise.resolve(result);
  const c: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => thenable.then(resolve, reject),
    catch: (reject: (e: unknown) => void) => thenable.catch(reject),
  };
  for (const m of ["eq", "neq", "in", "not", "is", "ilike", "or", "order", "filter", "match"]) {
    c[m] = vi.fn((..._a: unknown[]) => c);
  }
  c.range = vi.fn((from: number, _to: number) => { captured.rangeCalls.push(from); return c; }) as never;
  c.limit = vi.fn(() => c) as never;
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
  vi.mocked(requirePermissionAnyOfHolder).mockClear();
  vi.mocked(requirePermissionAnyOfHolder).mockImplementation((async () => MOCK_AUTH) as never);
});

import { requirePermission, requirePermissionAnyOf } from "@/lib/auth/authorization";
const requirePermissionHolder = requirePermission;
const requirePermissionAnyOfHolder = requirePermissionAnyOf;

interface JsonBody {
  data?: unknown;
  meta?: { pagination?: { page: number; perPage: number; total: number } };
  error?: { code: string; message: string; correlationId?: string; details?: unknown };
}
function jsonBody(r: Response) {
  return r.json() as Promise<JsonBody>;
}

const DB_ERR = { code: "XX000", message: "relation does_not_exist boom" };

/** A raw DB/PostgREST message must never reach the client body (stringified or not).
 *  Reads the body once as text, then parses JSON from that text (Response.clone
 *  on an already-consumed NextResponse body throws, so we avoid a second read). */
async function assertNoDbLeak(r: Response): Promise<JsonBody> {
  const text = await r.text();
  expect(text).not.toContain(DB_ERR.message);
  expect(text).not.toContain(DB_ERR.code);
  const body = JSON.parse(text) as JsonBody;
  expect(body.error?.message).not.toContain("boom");
  expect(body.error?.message).not.toContain("XX000");
  return body;
}

// ===========================================================================
// §2A — admin/finance/transactions SEARCH branch (two unchecked query paths)
// ===========================================================================
describe("§2A: admin/finance/transactions search branch — DB error → 500 (not 200 empty)", () => {
  const REQ = (search: string) => new Request(`http://localhost/api/v1/admin/finance/transactions?search=${encodeURIComponent(search)}`) as unknown as Request;

  it("payments query error → 500 internal_error, not 200 { payments: [], bookings: [] }", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/route");
    // payment_attempts errors; bookings is fine. The route must fail on the
    // first erroring query and NOT return a partial/empty 200.
    wireFrom({ payment_attempts: { data: null, error: DB_ERR }, bookings: { data: [], count: 0, error: null } });
    const r = await GET(REQ("INV-42"));
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("search payments"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("bookings query error → 500 internal_error (even if payments succeeded)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/route");
    wireFrom({ payment_attempts: { data: [{ id: "pa1" }], error: null }, bookings: { data: null, error: DB_ERR } });
    const r = await GET(REQ("BKG-9"));
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("search bookings"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("successful search with zero matches still returns 200 { payments: [], bookings: [] }", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/route");
    wireFrom({ payment_attempts: { data: [], error: null }, bookings: { data: [], error: null } });
    const r = await GET(REQ("no-such-ref"));
    expect(r.status).toBe(200);
    const data = (await jsonBody(r)).data as { payments: unknown[]; bookings: unknown[] };
    expect(data.payments).toEqual([]);
    expect(data.bookings).toEqual([]);
  });

  it("authorization unchanged: denial → 403 (finance.transactions.read)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/route");
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await GET(REQ("x"));
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("finance.transactions.read");
  });
});

// ===========================================================================
// §2B — six admin list routes: silent-swallow → internal_error
// ===========================================================================
// Each route gets the same four assertions: DB error → 500 + no leak + logged;
// legitimate empty → 200; auth unchanged. Consolidated to keep the file tight.

type RouteSpec = {
  label: string;
  importPath: string;
  table: string;
  url: string;
  perm: string;
  anyOf?: boolean;
  // The page-1/perPage expected in the success body (for the empty-success guard).
  successMeta?: { page: number; perPage: number; total: number };
};

const SPECS: RouteSpec[] = [
  { label: "admin/review-reports", importPath: "@/app/api/v1/admin/review-reports/route", table: "review_reports", url: "http://localhost/api/v1/admin/review-reports", perm: "admin.reviews.moderate", successMeta: { page: 1, perPage: 50, total: 0 } },
  { label: "admin/reviews/queue", importPath: "@/app/api/v1/admin/reviews/queue/route", table: "reviews", url: "http://localhost/api/v1/admin/reviews/queue", perm: "admin.reviews.moderate", successMeta: { page: 1, perPage: 20, total: 0 } },
  { label: "admin/properties", importPath: "@/app/api/v1/admin/properties/route", table: "properties", url: "http://localhost/api/v1/admin/properties", perm: "operations.properties.read_all", anyOf: true, successMeta: { page: 1, perPage: 20, total: 0 } },
  { label: "admin/finance/refunds", importPath: "@/app/api/v1/admin/finance/refunds/route", table: "refunds", url: "http://localhost/api/v1/admin/finance/refunds", perm: "finance.refunds.approve", successMeta: { page: 1, perPage: 50, total: 0 } },
  { label: "admin/finance/commissions", importPath: "@/app/api/v1/admin/finance/commissions/route", table: "referral_attribution_snapshots", url: "http://localhost/api/v1/admin/finance/commissions", perm: "finance.commissions.approve", successMeta: { page: 1, perPage: 50, total: 0 } },
  { label: "admin/bookings", importPath: "@/app/api/v1/admin/bookings/route", table: "bookings", url: "http://localhost/api/v1/admin/bookings", perm: "operations.bookings.read_all", anyOf: true, successMeta: { page: 1, perPage: 20, total: 0 } },
];

for (const spec of SPECS) {
  describe(`§2B: ${spec.label} — DB error → 500 (was 200 empty)`, () => {
    it("DB error → 500 internal_error, not 200 with empty list + total:0", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mod = await import(spec.importPath);
      wireFrom({ [spec.table]: { data: null, count: 0, error: DB_ERR } });
      const r = await mod.GET(new Request(spec.url) as unknown as Request);
      expect(r.status).toBe(500);
      const body = await assertNoDbLeak(r);
      expect(body.error?.code).toBe("internal_error");
      // The old swallow returned { data: [], meta.pagination.total: 0 } with 200.
      expect(body.data).toBeUndefined();
      expect(spy).toHaveBeenCalledWith(expect.stringContaining(spec.label), expect.objectContaining({ code: DB_ERR.code }));
      spy.mockRestore();
    });

    it("successful query returning zero rows → legitimate 200 empty success", async () => {
      const mod = await import(spec.importPath);
      wireFrom({ [spec.table]: { data: [], count: 0, error: null } });
      const r = await mod.GET(new Request(spec.url) as unknown as Request);
      expect(r.status).toBe(200);
      const body = await jsonBody(r);
      expect(body.data).toEqual([]);
      if (spec.successMeta) {
        expect(body.meta?.pagination).toMatchObject(spec.successMeta);
      }
    });

    it(`authorization unchanged: denial → 403 (${spec.perm})`, async () => {
      const mod = await import(spec.importPath);
      if (spec.anyOf) {
        vi.mocked(requirePermissionAnyOfHolder).mockImplementationOnce(denyPermission as never);
      } else {
        vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
      }
      const r = await mod.GET(new Request(spec.url) as unknown as Request);
      expect(r.status).toBe(403);
      if (spec.anyOf) {
        expect(requirePermissionAnyOfHolder).toHaveBeenCalled();
      } else {
        expect(requirePermissionHolder).toHaveBeenCalledWith(spec.perm);
      }
    });
  });
}
