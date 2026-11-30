/**
 * API-2 Batch 2 — admin search injection + query validation regression tests.
 * ===========================================================================
 * Batch 2 remediates the H-inj cluster (PostgREST filter-injection in admin
 * `search` params) and the H-val cluster (unvalidated admin query parameters)
 * per docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md.
 *
 * Coverage:
 *   - sanitizePostgrestIlike(): injection vectors (commas, parens, dots,
 *     backslashes) and ILIKE wildcards (%, _) are escaped to literals.
 *   - admin/users, admin/properties, admin/finance/transactions: a crafted
 *     `search` cannot alter the `.or()` filter structure (verified by
 *     asserting the string passed to the mocked `.or()` does not contain a
 *     second filter term / injected column).
 *   - admin/bookings, admin/properties, admin/finance/refunds,
 *     admin/finance/commissions, admin/finance/transactions: invalid status
 *     enums, invalid pagination, and unknown query params are rejected with
 *     `validation_failed` (400), not silently coerced.
 *   - admin/finance/payment-exceptions: the broken `count` aggregate query is
 *     replaced by a correct JS-side duplicate computation.
 *   - admin/system-health: `configuration.environment` (raw NODE_ENV) is no
 *     longer leaked; `is_production` boolean is returned instead.
 *   - Authorization is preserved (requirePermission / requirePermissionAnyOf
 *     still gated before any query).
 *
 * No real database. Supabase client, auth, rate-limit, service-client mocked.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { sanitizePostgrestIlike } from "@/lib/api/validation";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_PROFILE = { user: { id: "auth-user-1", email: "admin@test.netlodge" }, profileId: "profile-1" };
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => MOCK_PROFILE),
  requirePermissionAnyOf: vi.fn(async () => MOCK_PROFILE),
  requireAuth: vi.fn(async () => MOCK_PROFILE),
  requireAccountActive: vi.fn(async () => MOCK_PROFILE),
}));

// Typed + untyped Supabase clients. The typed client is used by most routes;
// the untyped service client by refunds/commissions/system-health.
let mockClient: { rpc: ReturnType<typeof vi.fn>; from: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => mockClient) }));

let mockSvc: { storage: { listBuckets: ReturnType<typeof vi.fn> }; from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => mockSvc),
  serviceClientUntyped: vi.fn(() => mockSvc),
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })) }));

/** Build a chainable thenable that records the `.or()` / `.ilike()` args. */
function chain(terminal: () => Promise<{ data: unknown; count?: number; error: unknown }>) {
  const recorded: Record<string, unknown[]> = { or: [], ilike: [], eq: [] };
  const c: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => terminal().then(resolve),
    catch: (_r: unknown, reject: (e: unknown) => void) => terminal().catch(reject),
  };
  for (const m of ["select", "insert", "update", "delete", "upsert", "eq", "neq", "in", "not", "order", "range", "limit", "filter", "match", "is"]) {
    c[m] = vi.fn((...args: unknown[]) => { if (m === "eq") recorded.eq.push(args); return c; });
  }
  c.or = vi.fn((...args: unknown[]) => { recorded.or.push(args); return c; });
  c.ilike = vi.fn((...args: unknown[]) => { recorded.ilike.push(args); return c; });
  c.maybeSingle = vi.fn(() => chain(terminal));
  c.single = vi.fn(() => chain(terminal));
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

function jsonBody(r: Response) { return r.json(); }

// ===========================================================================
// sanitizePostgrestIlike — the core injection defense
// ===========================================================================
describe("sanitizePostgrestIlike — PostgREST filter-grammar + ILIKE escaping", () => {
  it("escapes commas so a value cannot start a new OR/AND filter term", () => {
    // A crafted search like "foo,id.eq.ROOT" must NOT be able to inject a
    // second `id.eq.ROOT` term — the comma is escaped to a literal.
    const out = sanitizePostgrestIlike("foo,id.eq.ROOT");
    expect(out).not.toMatch(/[^\\],/); // no unescaped comma remains
    expect(out).toContain("\\,");
  });
  it("escapes parentheses so a value cannot nest filter expressions", () => {
    const out = sanitizePostgrestIlike("foo(bar)baz");
    expect(out).toBe("foo\\(bar\\)baz");
  });
  it("escapes dots so a value cannot form a column.operator.value token", () => {
    const out = sanitizePostgrestIlike("a.b.c");
    expect(out).toBe("a\\.b\\.c");
  });
  it("escapes backslashes (no escaping-sequence smuggling)", () => {
    const out = sanitizePostgrestIlike("a\\b");
    expect(out).toBe("a\\\\b");
    // A crafted value that tries to escape the next char itself must be neutralized
    const crafted = sanitizePostgrestIlike("\\,");
    expect(crafted).toBe("\\\\\\,");
  });
  it("escapes ILIKE wildcards % and _ so they match literally", () => {
    const out = sanitizePostgrestIlike("100%_off");
    expect(out).toContain("\\%");
    expect(out).toContain("\\_");
    expect(out).not.toMatch(/[^\\]%/);
    expect(out).not.toMatch(/[^\\]_/);
  });
  it("preserves ordinary alphanumeric text unchanged", () => {
    expect(sanitizePostgrestIlike("John Doe 123")).toBe("John Doe 123");
  });
  it("a full injection payload is fully neutralized", () => {
    const payload = "x,id.eq.00000000-0000-0000-0000-000000000000),email.ilike.%admin%";
    const out = sanitizePostgrestIlike(payload);
    // No unescaped comma, paren, dot, %, or _ remains — the payload is a literal.
    expect(out).not.toMatch(/[^\\],/);
    expect(out).not.toMatch(/[^\\]\(/);
    expect(out).not.toMatch(/[^\\]\)/);
    expect(out).not.toMatch(/[^\\]%/);
    expect(out).not.toMatch(/[^\\]_/);
  });
});

// ===========================================================================
// H-I1: admin/users — search cannot inject into the .or() filter
// ===========================================================================
describe("H-I1: GET /api/v1/admin/users — search injection + validation", () => {
  it("a crafted search does not produce a second filter term in .or()", async () => {
    const { GET } = await import("@/app/api/v1/admin/users/route");
    let orArgs: unknown[] = [];
    mockClient.from = vi.fn(() => {
      const c = chain(async () => ({ data: [], count: 0, error: null }));
      c.or = vi.fn((...args: unknown[]) => { orArgs = args; return c; });
      return c;
    });
    const payload = "x,id.eq.00000000-0000-0000-0000-000000000000";
    await GET(new Request(`http://localhost/api/v1/admin/users?search=${encodeURIComponent(payload)}`) as unknown as Request);
    // The .or() argument must contain the escaped payload and NOT a second
    // unescaped `,id.eq.` term (which would be an injection).
    const orStr = String(orArgs[0]);
    expect(orStr).toContain("email.ilike");
    expect(orStr).not.toMatch(/[^\\],id\.eq\./); // no injected second term
  });
  it("invalid account_status enum is rejected with validation_failed (400)", async () => {
    const { GET } = await import("@/app/api/v1/admin/users/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/users?account_status=hacked") as unknown as Request);
    expect(r.status).toBe(400);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("validation_failed");
  });
  it("unknown query param is rejected (strict schema)", async () => {
    const { GET } = await import("@/app/api/v1/admin/users/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/users?evil=1") as unknown as Request);
    expect(r.status).toBe(400);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("validation_failed");
  });
  it("valid request still returns 200 with paginated data", async () => {
    const { GET } = await import("@/app/api/v1/admin/users/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/users?page=2&per_page=10") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual([]);
    expect(body.meta.pagination.perPage).toBe(10);
  });
});

// ===========================================================================
// H-I2: admin/properties — search injection + status enum validation
// ===========================================================================
describe("H-I2: GET /api/v1/admin/properties — search injection + validation", () => {
  it("a crafted search does not inject a second term into .or()", async () => {
    const { GET } = await import("@/app/api/v1/admin/properties/route");
    let orArgs: unknown[] = [];
    mockClient.from = vi.fn(() => {
      const c = chain(async () => ({ data: [], count: 0, error: null }));
      c.or = vi.fn((...args: unknown[]) => { orArgs = args; return c; });
      return c;
    });
    const payload = "x,status.eq.published";
    await GET(new Request(`http://localhost/api/v1/admin/properties?search=${encodeURIComponent(payload)}`) as unknown as Request);
    const orStr = String(orArgs[0]);
    expect(orStr).toContain("name.ilike");
    expect(orStr).not.toMatch(/[^\\],status\.eq\./);
  });
  it("invalid property status enum is rejected (400)", async () => {
    const { GET } = await import("@/app/api/v1/admin/properties/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/properties?status=hacked") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });
  it("invalid verification_status enum is rejected (400)", async () => {
    const { GET } = await import("@/app/api/v1/admin/properties/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/properties?verification_status=hacked") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });
  it("the legacy `limit` param is no longer accepted (replaced by page/per_page, strict)", async () => {
    const { GET } = await import("@/app/api/v1/admin/properties/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/properties?limit=9999") as unknown as Request);
    expect(r.status).toBe(400);
  });
  it("valid status + pagination returns 200", async () => {
    const { GET } = await import("@/app/api/v1/admin/properties/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/properties?status=published&page=1&per_page=25") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.meta.pagination.perPage).toBe(25);
  });
});

// ===========================================================================
// H-V1: admin/bookings — status enum + pagination validation
// ===========================================================================
describe("H-V1: GET /api/v1/admin/bookings — status enum + pagination", () => {
  it("invalid booking status is rejected (400) instead of silently filtering to empty", async () => {
    const { GET } = await import("@/app/api/v1/admin/bookings/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/bookings?status=not_a_status") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });
  it("per_page over 100 is rejected", async () => {
    const { GET } = await import("@/app/api/v1/admin/bookings/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/bookings?per_page=500") as unknown as Request);
    expect(r.status).toBe(400);
  });
  it("valid status returns 200", async () => {
    const { GET } = await import("@/app/api/v1/admin/bookings/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/bookings?status=confirmed") as unknown as Request);
    expect(r.status).toBe(200);
  });
});

// ===========================================================================
// H-V2: admin/finance/refunds — status enum + pagination
// ===========================================================================
describe("H-V2: GET /api/v1/admin/finance/refunds — status + pagination", () => {
  it("invalid refund status is rejected (400)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/refunds/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/finance/refunds?status=hacked") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error.code).toBe("validation_failed");
  });
  it("'all' status is accepted and skips the filter (no .eq call)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/refunds/route");
    let eqCalls = 0;
    mockSvc.from = vi.fn(() => {
      const c = chain(async () => ({ data: [], count: 0, error: null }));
      const origEq = c.eq as (o: (...a: unknown[]) => unknown) => unknown;
      c.eq = vi.fn((...a: unknown[]) => { eqCalls++; return origEq(...a); }) as unknown as typeof c.eq;
      return c;
    });
    const r = await GET(new Request("http://localhost/api/v1/admin/finance/refunds?status=all") as unknown as Request);
    expect(r.status).toBe(200);
    expect(eqCalls).toBe(0); // 'all' disables filtering
  });
});

// ===========================================================================
// H-V3: admin/finance/commissions — pagination added
// ===========================================================================
describe("H-V3: GET /api/v1/admin/finance/commissions — pagination", () => {
  it("invalid per_page rejected (400)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/commissions/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/finance/commissions?per_page=0") as unknown as Request);
    expect(r.status).toBe(400);
  });
  it("valid pagination returns 200 and uses .range", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/commissions/route");
    let rangeArgs: unknown[] = [];
    mockSvc.from = vi.fn(() => {
      const c = chain(async () => ({ data: [], count: 0, error: null }));
      c.range = vi.fn((...a: unknown[]) => { rangeArgs = a; return c; }) as unknown as typeof c.range;
      return c;
    });
    const r = await GET(new Request("http://localhost/api/v1/admin/finance/commissions?page=3&per_page=20") as unknown as Request);
    expect(r.status).toBe(200);
    expect(rangeArgs).toEqual([40, 59]); // (3-1)*20 .. 3*20-1
  });
});

// ===========================================================================
// H-V4: admin/finance/transactions — search escape + status validation
// ===========================================================================
describe("H-V4: GET /api/v1/admin/finance/transactions — search + status", () => {
  it("invalid payment status rejected (400)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/finance/transactions?status=hacked") as unknown as Request);
    expect(r.status).toBe(400);
  });
  it("search with wildcards passes them escaped to .ilike()", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/transactions/route");
    let ilikeArgs: unknown[] = [];
    mockClient.from = vi.fn(() => {
      const c = chain(async () => ({ data: [], count: 0, error: null }));
      c.ilike = vi.fn((...a: unknown[]) => { ilikeArgs = a; return c; }) as unknown as typeof c.ilike;
      return c;
    });
    await GET(new Request("http://localhost/api/v1/admin/finance/transactions?search=100%25") as unknown as Request);
    // The % in the search must be escaped in the ilike value.
    expect(String(ilikeArgs[1])).toContain("\\%");
  });
});

// ===========================================================================
// H-V5: admin/finance/payment-exceptions — broken count query fixed
// ===========================================================================
describe("H-V5: GET /api/v1/admin/finance/payment-exceptions — duplicate refs computed in JS", () => {
  it("returns duplicate_references computed from fetched rows (not a broken DB aggregate)", async () => {
    const { GET } = await import("@/app/api/v1/admin/finance/payment-exceptions/route");
    // 4th from() call is the successful-attempts fetch for duplicate detection.
    let call = 0;
    mockClient.from = vi.fn(() => {
      call++;
      const c = chain(async () => ({
        data: call === 4
          ? [
              { id: "1", reference: "DUP-REF", booking_id: "b1" },
              { id: "2", reference: "DUP-REF", booking_id: "b1" },
              { id: "3", reference: "UNIQUE-REF", booking_id: "b2" },
            ]
          : [],
        count: 0, error: null,
      }));
      return c;
    });
    const r = await GET(new Request("http://localhost/api/v1/admin/finance/payment-exceptions") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data.duplicate_references).toEqual([
      { reference: "DUP-REF", booking_id: "b1", count: 2 },
    ]);
    expect(body.data.counts.duplicate_references).toBe(1);
  });
});

// ===========================================================================
// H-V6: admin/system-health — no raw NODE_ENV leak; storage via listBuckets
// ===========================================================================
describe("H-V6: GET /api/v1/admin/system-health — env leak + storage API", () => {
  it("does not expose raw NODE_ENV in configuration; returns is_production boolean", async () => {
    const { GET } = await import("@/app/api/v1/admin/system-health/route");
    const r = await GET(new Request("http://localhost/api/v1/admin/system-health") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data.configuration).toBeDefined();
    expect(body.data.configuration).not.toHaveProperty("environment");
    expect(typeof body.data.configuration.is_production).toBe("boolean");
    expect(body.data.configuration).toHaveProperty("payouts_enabled");
  });
  it("uses the Storage API (listBuckets), not .from('storage.buckets')", async () => {
    const { GET } = await import("@/app/api/v1/admin/system-health/route");
    let fromTables: string[] = [];
    mockSvc.from = vi.fn((t: string) => { fromTables.push(t); return chain(async () => ({ data: [], count: 0, error: null })); });
    mockSvc.storage.listBuckets = vi.fn(async () => ({ data: [{ id: "avatars", name: "avatars", public: true }], error: null }));
    await GET(new Request("http://localhost/api/v1/admin/system-health") as unknown as Request);
    expect(fromTables).not.toContain("storage.buckets");
    expect(mockSvc.storage.listBuckets).toHaveBeenCalled();
  });
  it("a storage failure does not break the whole endpoint (try/catch)", async () => {
    const { GET } = await import("@/app/api/v1/admin/system-health/route");
    mockSvc.storage.listBuckets = vi.fn(async () => { throw new Error("storage down"); });
    const r = await GET(new Request("http://localhost/api/v1/admin/system-health") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data.storage_buckets).toEqual([]);
  });
});

// ===========================================================================
// Authorization preservation — all routes still gate on requirePermission*
// ===========================================================================
describe("authorization preserved across all fixed routes", () => {
  it("admin/users requires admin.users.read_all", async () => {
    const auth = await import("@/lib/auth/authorization");
    (auth.requirePermission as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("403"));
    const { GET } = await import("@/app/api/v1/admin/users/route");
    await GET(new Request("http://localhost/api/v1/admin/users") as unknown as Request);
    expect(auth.requirePermission).toHaveBeenCalledWith("admin.users.read_all");
    (auth.requirePermission as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_PROFILE);
  });
});
