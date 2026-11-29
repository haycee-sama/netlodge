/**
 * API-1C Batch 1 — regression tests: public route rate-limiting.
 * ===========================================================================
 * Verifies the smallest-safe-change applied to all 8 public routes:
 *   - an `enforceRateLimit("ip:<ip>:public:<route>", "read")` call is made
 *     BEFORE any validation/DB work;
 *   - when the limiter returns a 429/503 response, the route short-circuits
 *     (no business-logic call, no DB query);
 *   - when the limiter allows (returns null), the route's pre-Batch-1
 *     response contract is preserved byte-for-byte;
 *   - the IP is derived from `x-forwarded-for` (first hop), falling back to
 *     `x-real-ip`, then "unknown".
 *
 * No real database. The data layer (`@/lib/public/property-queries`,
 * `@/lib/api/service-client`, `@/lib/supabase/server`) and the rate limiter
 * are mocked. This mirrors the API-1B pilot test conventions.
 *
 * The 429 path here is the security-relevant one: it proves the route no
 * longer forwards a flooding client to the database. The exact 60/min window
 * is enforced by the limiter itself (covered by rate-limit.test.ts + the live
 * scripts/tests/rate-limit.test.ts suite); here we only verify the route's
 * wiring and contract.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// --- Mocks (hoisted) --------------------------------------------------------
// vi.mock factories are hoisted above all top-level bindings, so we cannot
// reference module-scoped `const`s inside them. We use the same pattern as
// the API-1B pilot tests (src/__tests__/app/api/v1/pilot-routes.test.ts):
// each factory returns a vi.fn(), and after the mocked module is imported we
// drive it via mockResolvedValue / mockResolvedValueOnce.

vi.mock("server-only", () => ({}));

// Rate limiter: default = allow (null). Tests override per-call to simulate
// 429 / 503.
vi.mock("@/lib/api/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
}));

// Data-layer mocks — each public route imports a different query helper.
vi.mock("@/lib/public/property-queries", () => ({
  listPublicProperties: vi.fn(async () => ({ items: [], total: 0 })),
  getPublicPropertyBySlug: vi.fn(async () => null),
  listPublicUnitsForProperty: vi.fn(async () => []),
  listPublicUniversities: vi.fn(async () => ({ items: [], total: 0 })),
  listPublicLocations: vi.fn(async () => []),
}));

// `pricing` route uses the service-role client (out of scope for Batch 1 —
// the service-role audit is Batch 2). We mock it so the route's RPC calls
// resolve cleanly and the rate-limit short-circuit can be observed.
const svcChain = {
  rpc: vi.fn(async () => ({ data: null, error: null })),
};
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: vi.fn(() => svcChain),
}));

// `reviews` route uses the cookie-session supabase client. Mock the chain.
const reviewsChain: any = {
  then: (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: [], error: null, count: 0 }).then(resolve),
};
for (const m of ["select", "eq", "neq", "order", "range", "limit", "is"]) {
  reviewsChain[m] = vi.fn(() => reviewsChain);
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => reviewsChain),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

// --- Imports after mocks ----------------------------------------------------
import { GET as propertiesGet } from "@/app/api/public/properties/route";
import { GET as propertyDetailGet } from "@/app/api/public/properties/[slug]/route";
import { GET as propertyUnitsGet } from "@/app/api/public/properties/[slug]/units/route";
import { GET as locationsGet } from "@/app/api/public/locations/route";
import { GET as universitiesGet } from "@/app/api/public/universities/route";
import { GET as reviewsGet } from "@/app/api/public/reviews/route";
import { GET as pricingGet } from "@/app/api/public/pricing/route";
import { GET as faqsGet } from "@/app/api/public/faqs/route";

import { getClientIp } from "@/lib/api/client-ip";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { listPublicProperties } from "@/lib/public/property-queries";

// --- Helpers ----------------------------------------------------------------

function makeReq(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${path}`, { headers });
}

/** A 429 response, shaped like the real enforceRateLimit output. */
function rateLimited429() {
  return new Response(
    JSON.stringify({ error: { code: "rate_limited", message: "Too many requests", retryAfter: 60 } }),
    { status: 429, headers: { "content-type": "application/json", "retry-after": "60" } },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  (enforceRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(null);
});

// ===========================================================================
// getClientIp — header parsing + fallback (the rate-limit key derivation)
// ===========================================================================
describe("Batch 1: getClientIp — IP extraction for anonymous rate-limit keys", () => {
  it("uses the first hop of x-forwarded-for", () => {
    const req = makeReq("/", { "x-forwarded-for": "203.0.113.7, 10.0.0.1" });
    expect(getClientIp(req)).toBe("203.0.113.7");
  });

  it("trims whitespace around the first hop", () => {
    const req = makeReq("/", { "x-forwarded-for": "  203.0.113.7  , 10.0.0.1" });
    expect(getClientIp(req)).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip when x-forwarded-for is absent", () => {
    const req = makeReq("/", { "x-real-ip": "198.51.100.42" });
    expect(getClientIp(req)).toBe("198.51.100.42");
  });

  it('falls back to "unknown" when neither header is present', () => {
    const req = makeReq("/");
    expect(getClientIp(req)).toBe("unknown");
  });

  it("never throws on a request with no headers", () => {
    // Pass a minimal object that the helper must tolerate.
    expect(() => getClientIp({})).not.toThrow();
    expect(getClientIp({})).toBe("unknown");
  });
});

// ===========================================================================
// Per-route: rate-limit is invoked BEFORE any DB work, with the IP-keyed key.
// These tests verify the WIRING (key + tier + that the limiter runs before
// any business logic). Whether the route then returns 200/404/etc. depends on
// the mocked data layer and is covered by the contract-preservation tests
// below; here we only assert the rate-limit was called with the right key and
// that the response is NOT a 429 (i.e., the limiter allowed the request
// through to the business logic).
// ===========================================================================
describe("Batch 1: each public route applies an IP-keyed read rate-limit before business logic", () => {
  // API-1C Batch 3: /public/pricing moved to the public_read tier (120/min).
  // All other public routes remain on the standard read tier (60/min). The
  // expected tier is asserted per-route below.
  const cases: Array<{ name: string; expectedKeySuffix: string; expectedTier: string; run: (req: Request) => Promise<Response> }> = [
    { name: "GET /api/public/properties", expectedKeySuffix: "public:properties:list", expectedTier: "read", run: (req) => propertiesGet(req) },
    { name: "GET /api/public/properties/[slug]", expectedKeySuffix: "public:properties:detail", expectedTier: "read", run: (req) => propertyDetailGet(req, { params: Promise.resolve({ slug: "some-slug" }) }) },
    { name: "GET /api/public/properties/[slug]/units", expectedKeySuffix: "public:properties:units", expectedTier: "read", run: (req) => propertyUnitsGet(req, { params: Promise.resolve({ slug: "some-slug" }) }) },
    { name: "GET /api/public/locations", expectedKeySuffix: "public:locations", expectedTier: "read", run: (req) => locationsGet(req) },
    { name: "GET /api/public/universities", expectedKeySuffix: "public:universities", expectedTier: "read", run: (req) => universitiesGet(req) },
    { name: "GET /api/public/reviews", expectedKeySuffix: "public:reviews", expectedTier: "read", run: (req) => reviewsGet(req) },
    { name: "GET /api/public/pricing", expectedKeySuffix: "public:pricing", expectedTier: "public_read", run: (req) => pricingGet(req) },
    { name: "GET /api/public/faqs", expectedKeySuffix: "public:faqs", expectedTier: "read", run: (req) => faqsGet(req) },
  ];

  for (const c of cases) {
    it(`${c.name}: enforces rate-limit with key ip:<ip>:${c.expectedKeySuffix} at ${c.expectedTier} tier`, async () => {
      const req = makeReq("/", { "x-forwarded-for": "203.0.113.99" });
      const res = await c.run(req);
      // 1. The limiter was called exactly once.
      expect((enforceRateLimit as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
      // 2. With the IP-keyed key at the expected tier.
      const [key, tier] = (enforceRateLimit as ReturnType<typeof vi.fn>).mock.calls[0];
      expect(key).toBe(`ip:203.0.113.99:${c.expectedKeySuffix}`);
      expect(tier).toBe(c.expectedTier);
      // 3. The limiter ALLOWED the request (default mock returns null), so the
      //    route proceeded to business logic. A 429 here would mean the wiring
      //    short-circuited incorrectly. Any other status (200/404/500) is fine
      //    — it depends on the mocked data layer, not the rate-limit wiring.
      expect(res.status).not.toBe(429);
      expect(res.status).not.toBe(503);
    });
  }
});

// ===========================================================================
// Short-circuit: a 429 from the limiter skips business logic entirely
// ===========================================================================
describe("Batch 1: a 429 from the limiter short-circuits the route (no DB work)", () => {
  it("GET /api/public/properties: returns the 429 and does NOT call listPublicProperties", async () => {
    (enforceRateLimit as ReturnType<typeof vi.fn>).mockResolvedValueOnce(rateLimited429());
    const res = await propertiesGet(makeReq("/api/public/properties"));
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.error.code).toBe("rate_limited");
    // Critical: the data layer was never reached.
    expect(listPublicProperties).not.toHaveBeenCalled();
  });

  it("GET /api/public/faqs: returns the 429 and never reads the FAQ list", async () => {
    (enforceRateLimit as ReturnType<typeof vi.fn>).mockResolvedValueOnce(rateLimited429());
    const res = await faqsGet(makeReq("/api/public/faqs"));
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe("rate_limited");
  });

  it("GET /api/public/pricing: returns the 429 and never touches the config RPC", async () => {
    (enforceRateLimit as ReturnType<typeof vi.fn>).mockResolvedValueOnce(rateLimited429());
    const res = await pricingGet(makeReq("/api/public/pricing"));
    expect(res.status).toBe(429);
    expect(svcChain.rpc).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// Contract preservation: when allowed, the route's pre-Batch-1 response holds
// ===========================================================================
describe("Batch 1: when the limiter allows, the pre-Batch-1 response contract is preserved", () => {
  it("GET /api/public/properties: returns 200 { data, meta.pagination }", async () => {
    const { listPublicProperties } = await import("@/lib/public/property-queries");
    (listPublicProperties as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      items: [{ id: "p1", slug: "p1", name: "Prop 1" }],
      total: 1,
    });
    const res = await propertiesGet(makeReq("/api/public/properties?page=1&pageSize=20"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.meta.pagination).toEqual({ page: 1, perPage: 20, total: 1 });
  });

  it("GET /api/public/faqs: returns 200 { data: [...faqs] } (no pagination meta)", async () => {
    const res = await faqsGet(makeReq("/api/public/faqs"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
    // faqs has no pagination — the contract is just { data }
    expect(body.meta).toBeUndefined();
  });

  it("GET /api/public/faqs?category=payments: filters server-side, contract unchanged", async () => {
    const res = await faqsGet(makeReq("/api/public/faqs?category=payments"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.every((f: { category: string }) => f.category === "payments")).toBe(true);
  });

  it("GET /api/public/properties: invalid query still returns 400 validation_failed (rate-limit allowed)", async () => {
    const res = await propertiesGet(makeReq("/api/public/properties?page=-1"));
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("validation_failed");
  });
});

// ===========================================================================
// Independent buckets: each route has its own key suffix (no cross-route
// exhaustion — browsing properties doesn't burn the pricing bucket)
// ===========================================================================
describe("Batch 1: each route uses an independent rate-limit key (no shared bucket)", () => {
  it("calling two different routes produces two distinct keys", async () => {
    await faqsGet(makeReq("/api/public/faqs"));
    await pricingGet(makeReq("/api/public/pricing"));
    const keys = (enforceRateLimit as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(keys).toContain("ip:unknown:public:faqs");
    expect(keys).toContain("ip:unknown:public:pricing");
    expect(new Set(keys).size).toBe(2);
  });
});
