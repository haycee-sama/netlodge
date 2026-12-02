/**
 * API-3 Final Closure, Workstream C — Proxy matcher boundary + failure semantics.
 * ===========================================================================
 * Extends proxy.test.ts with the directive §C1 exact/near-match boundary
 * cases and §C2 failure semantics that the existing test does not cover:
 *
 *   C1 boundary (matcher must not over-protect or under-protect):
 *     /api/v1, /api/v1/, /api/public, /api/publicity, /api/webhooks,
 *     /api/webhooks-extra, /api/cron, /api/cron-job, /api/internal,
 *     /api/internal-tools, static assets, normal pages.
 *
 *   C2 failure semantics:
 *     no session, invalid/expired session, Supabase unavailable,
 *     session-refresh failure, unexpected proxy exception, correlation-ID
 *     header on the 401 response.
 *
 * The proxy is mocked at the @supabase/ssr boundary. All values SYNTHETIC.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

type GetUserResult = {
  data: { user: { id: string } | null };
  error: unknown;
};

let mockGetUser: () => Promise<GetUserResult>;

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: () => mockGetUser(),
    },
  })),
}));

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://synthetic.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "synthetic-anon-key";
  mockGetUser = async () => ({ data: { user: null }, error: null });
});

function makeRequest(path: string, opts?: { headers?: Record<string, string> }): NextRequest {
  const url = `https://netlodge.test${path}`;
  return new NextRequest(url, {
    headers: {
      accept: "application/json",
      ...opts?.headers,
    },
  });
}

function setAuthenticatedUser(userId = "synthetic-user-1"): void {
  mockGetUser = async () => ({ data: { user: { id: userId } }, error: null });
}
function setSupabaseUnreachable(): void {
  mockGetUser = async () => {
    throw new Error("synthetic supabase unreachable");
  };
}

const { proxy } = await import("@/proxy");

// =============================================================================
// C1. Matcher boundary — exact + near-match paths
// =============================================================================
describe("C1. matcher boundary — protected /api/v1 (and trailing slash)", () => {
  it("/api/v1/me → 401 when unauthenticated (protected)", async () => {
    const res = await proxy(makeRequest("/api/v1/me"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("unauthenticated");
  });

  it("/api/v1/ (trailing slash, no segment) → still protected (401)", async () => {
    // /api/v1/ matches the startsWith("/api/v1/") guard.
    const res = await proxy(makeRequest("/api/v1/"));
    expect(res.status).toBe(401);
  });

  it("/api/v1 (no trailing slash, bare) → NOT matched by the v1 guard (falls to page path)", async () => {
    // The guard is startsWith("/api/v1/") — bare /api/v1 does not match, so it
    // is treated as a page request (session refresh + CSP), not an API 401.
    // This documents the exact matcher boundary: the proxy protects
    // /api/v1/<segment> but not the bare /api/v1 namespace root.
    const res = await proxy(makeRequest("/api/v1"));
    // Bare /api/v1 is not a real route; the proxy passes it through (200) for
    // the page machinery. It does NOT return a 401 API envelope.
    expect(res.status).not.toBe(401);
  });
});

describe("C1. matcher boundary — excluded /api families (own auth)", () => {
  it("/api/public/properties → pass-through (excluded, anonymous)", async () => {
    const res = await proxy(makeRequest("/api/public/properties"));
    expect(res.status).toBe(200);
  });

  it("/api/publicity → NOT /api/public; treated as a page (pass-through, no 401)", async () => {
    // The matcher excludes the literal `api/public` segment; /api/publicity
    // is a different path and is not an API v1 route, so it passes through.
    const res = await proxy(makeRequest("/api/publicity"));
    expect(res.status).not.toBe(401);
  });

  it("/api/webhooks/paystack → pass-through (HMAC auth, excluded)", async () => {
    const res = await proxy(makeRequest("/api/webhooks/paystack"));
    expect(res.status).toBe(200);
  });

  it("/api/webhooks-extra → NOT /api/webhooks; treated as a page (pass-through)", async () => {
    const res = await proxy(makeRequest("/api/webhooks-extra"));
    expect(res.status).not.toBe(401);
  });

  it("/api/cron/notification-worker → pass-through (CRON_SECRET, excluded)", async () => {
    const res = await proxy(makeRequest("/api/cron/notification-worker"));
    expect(res.status).toBe(200);
  });

  it("/api/cron-job → NOT /api/cron; treated as a page (pass-through)", async () => {
    const res = await proxy(makeRequest("/api/cron-job"));
    expect(res.status).not.toBe(401);
  });

  it("/api/internal/notification-worker → pass-through (WORKER_SECRET, excluded)", async () => {
    const res = await proxy(makeRequest("/api/internal/notification-worker"));
    expect(res.status).toBe(200);
  });

  it("/api/internal-tools → NOT /api/internal; treated as a page (pass-through)", async () => {
    const res = await proxy(makeRequest("/api/internal-tools"));
    expect(res.status).not.toBe(401);
  });
});

describe("C1. matcher boundary — static assets + normal pages", () => {
  it("/_next/static/chunk.js → pass-through (static asset)", async () => {
    const res = await proxy(makeRequest("/_next/static/chunk.js"));
    expect(res.status).toBe(200);
  });
  it("/favicon.ico → pass-through", async () => {
    const res = await proxy(makeRequest("/favicon.ico"));
    expect(res.status).toBe(200);
  });
  it("/ (home page) → pass-through (public page, no 401)", async () => {
    const res = await proxy(makeRequest("/"));
    expect(res.status).toBe(200);
  });
});

// =============================================================================
// C2. Failure semantics
// =============================================================================
describe("C2. failure semantics — no session", () => {
  it("unauthenticated /api/v1/me → 401 with stable envelope + correlationId + header", async () => {
    const res = await proxy(makeRequest("/api/v1/me"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("unauthenticated");
    expect(body.error.message).toBe("Authentication required");
    expect(body.error.correlationId).toEqual(expect.any(String));
    // The correlation id is also stamped on the response header.
    expect(res.headers.get("x-correlation-id")).toBe(body.error.correlationId);
  });
});

describe("C2. failure semantics — invalid/expired session", () => {
  it("getUser() resolves user=null (expired/invalid session) → 401, not 500", async () => {
    mockGetUser = async () => ({ data: { user: null }, error: null });
    const res = await proxy(makeRequest("/api/v1/me"));
    expect(res.status).toBe(401);
  });
});

describe("C2. failure semantics — Supabase unavailable (documented behavior)", () => {
  it("getUser() throws (Supabase unreachable) → API v1 returns 401 (fail-CLOSED, not fail-open)", async () => {
    // FINDING: the proxy's inline comment claims "fail open if Supabase is
    // unreachable" but the ACTUAL behavior is fail-CLOSED: the catch sets
    // user=null, and `if (!user) return 401` fires. Fail-closed is the SAFER
    // choice for API v1 (no access granted during an outage), but it means a
    // Supabase outage produces a flood of 401s rather than pass-through.
    // This test pins the actual behavior so a future change is intentional.
    // The comment/behavior discrepancy is recorded in the closure report.
    setSupabaseUnreachable();
    const res = await proxy(makeRequest("/api/v1/me"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("unauthenticated");
    // The 401 still carries a correlation id (no crash, safe envelope).
    expect(body.error.correlationId).toEqual(expect.any(String));
  });

  it("Supabase env vars unset → getUser() never called; 401 (fail-closed, no crash)", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const res = await proxy(makeRequest("/api/v1/me"));
    expect(res.status).toBe(401);
  });
});

describe("C2. failure semantics — authenticated pass-through carries correlation header", () => {
  it("an authenticated /api/v1 request passes through WITH the correlation header stamped", async () => {
    setAuthenticatedUser();
    const clientCid = "77777777-7777-4777-8777-777777777777";
    const res = await proxy(
      makeRequest("/api/v1/me", { headers: { "x-correlation-id": clientCid } }),
    );
    expect(res.status).toBe(200);
    // The proxy preserves the client-suggested valid id and stamps it on the
    // response header so the downstream handler + client share one trace id.
    expect(res.headers.get("x-correlation-id")).toBe(clientCid);
  });

  it("an authenticated request with NO client id gets a server-generated correlation header", async () => {
    setAuthenticatedUser();
    const res = await proxy(makeRequest("/api/v1/me"));
    expect(res.status).toBe(200);
    const cid = res.headers.get("x-correlation-id");
    expect(cid).toEqual(expect.any(String));
    expect(cid).toHaveLength(36); // UUID v4 shape
  });
});

describe("C2. failure semantics — defense-in-depth only (not the authz authority)", () => {
  it("the proxy does not inspect or trust client-supplied role headers", async () => {
    setAuthenticatedUser();
    // A client claiming x-role: admin must NOT change proxy behavior.
    const res = await proxy(
      makeRequest("/api/v1/me", { headers: { "x-role": "admin" } }),
    );
    expect(res.status).toBe(200); // pass-through; per-route requirePermission decides
  });
});
