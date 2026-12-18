/**
 * Unit tests: src/lib/api/rate-limit.ts
 * ===========================================================================
 * Covers enforceRateLimit's fail-closed / fail-open behaviour when the Upstash
 * Redis backend is unavailable (no env vars configured). These paths are the
 * security-critical decisions documented in API-0:
 *
 *   - mutation tier: FAIL-CLOSED → 503 when Redis is down (secure default)
 *   - read tier:     FAIL-OPEN   → null (allow) when Redis is down
 *
 * The "limiter.limit() returns success/denied" paths require a live Upstash
 * instance and are covered by scripts/tests/rate-limit.test.ts (BLOCKED in
 * this sandbox — see API_PHASE_1A_KNOWN_GAPS.md).
 *
 * The module caches limiters in module-level vars, so we isolate by clearing
 * env vars AND using vi.resetModules() to get a fresh module instance per
 * test. This is the documented Vitest pattern for testing module-cached state.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Ensure no Upstash env vars leak from the host — we test the "no backend"
// path exclusively here.
beforeEach(() => {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});

// Mock server-only (rate-limit.ts imports it).
vi.mock("server-only", () => ({}));

// We import dynamically inside each test after resetting modules so the
// module-level _redis/_mutationLimiter/_readLimiter cache is fresh.
async function importFresh() {
  vi.resetModules();
  return (await import("@/lib/api/rate-limit")).enforceRateLimit;
}

describe("enforceRateLimit — backend unavailable (no Upstash env)", () => {
  it("returns null (ALLOW) for the READ tier — fail-open", async () => {
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("user-1:GET:/api/v1/me", "read");
    expect(res).toBeNull();
  });

  it("returns a 503 Response for the MUTATION tier — fail-closed", async () => {
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("user-1:POST:/api/v1/student/bookings", "mutation");
    expect(res).not.toBeNull();
    expect(res!.status).toBe(503);
    const body = await res!.json();
    expect(body.error.code).toBe("rate_limited");
  });

  it("defaults to the READ tier when tier is omitted — fail-open (null)", async () => {
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("user-1:GET:/api/v1/me");
    expect(res).toBeNull();
  });

  it("can fail closed for anonymous public reads when IP throttling is unavailable", async () => {
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("public:203.0.113.10:GET:/api/public/properties", "read", { failClosed: true });
    expect(res).not.toBeNull();
    expect(res!.status).toBe(503);
  });
});

describe("enforceRateLimit — disposable local integration environment", () => {
  it("bypasses the external Redis dependency only for an explicitly enabled local Supabase test", async () => {
    vi.stubEnv("NETLODGE_ALLOW_LOCAL_TEST_DB", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NODE_ENV", "development");
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("local-test:POST:/api/v1/student/bookings", "mutation");
    expect(res).toBeNull();
    vi.unstubAllEnvs();
  });

  it("does not bypass the mutation limiter in production, even with the local-test flag", async () => {
    vi.stubEnv("NETLODGE_ALLOW_LOCAL_TEST_DB", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NODE_ENV", "production");
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("production:POST:/api/v1/student/bookings", "mutation");
    expect(res?.status).toBe(503);
    vi.unstubAllEnvs();
  });

  it("does not bypass for a remote Supabase URL", async () => {
    vi.stubEnv("NETLODGE_ALLOW_LOCAL_TEST_DB", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NODE_ENV", "development");
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("remote:POST:/api/v1/student/bookings", "mutation");
    expect(res?.status).toBe(503);
    vi.unstubAllEnvs();
  });
});

describe("enforceRateLimit — 503 response shape (mutation fail-closed)", () => {
  it("returns JSON content-type", async () => {
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("k", "mutation");
    expect(res!.headers.get("content-type")).toContain("application/json");
  });

  it("does not leak the rate-limit key or internal details in the body", async () => {
    const enforceRateLimit = await importFresh();
    const sensitiveKey = "profile-secret-uuid:POST:/api/v1/admin/users";
    const res = await enforceRateLimit(sensitiveKey, "mutation");
    const text = await res!.text();
    expect(text).not.toContain("profile-secret-uuid");
    expect(text).not.toContain("/api/v1/admin/users");
  });

  it("uses the stable 'rate_limited' error code (consistent with the error contract)", async () => {
    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("k", "mutation");
    const body = await res!.json();
    expect(body.error.code).toBe("rate_limited");
  });
});

describe("enforceRateLimit — security invariant", () => {
  it("a mutation is NEVER silently allowed when the backend is down (fail-closed holds)", async () => {
    const enforceRateLimit = await importFresh();
    // Run many times — every single mutation call must be denied (503),
    // never null. This is the security guarantee.
    for (let i = 0; i < 5; i++) {
      const res = await enforceRateLimit(`user-${i}:POST:/api/v1/x`, "mutation");
      expect(res, `mutation ${i} must be denied when backend is down`).not.toBeNull();
      expect(res!.status).toBe(503);
    }
  });

  it("the rate-limit key is caller-supplied (not derived from a request body user id)", async () => {
    // enforceRateLimit takes a key string + optional tier — it does NOT read
    // a user id from a request. The caller (the route handler) is responsible
    // for building the key from the authenticated profileId. This is a static
    // contract check. `.length` is 1 because `tier` has a default value.
    const enforceRateLimit = await importFresh();
    expect(enforceRateLimit.length).toBe(1); // key (tier has a default) — no user/request param
  });
});


describe("enforceRateLimit — configured Redis limiter outcomes", () => {
  beforeEach(() => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis-test.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token-not-a-secret");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://test-project.supabase.co");
    vi.stubEnv("NODE_ENV", "test");
  });

  afterEach(() => {
    vi.doUnmock("@upstash/ratelimit");
    vi.doUnmock("@upstash/redis");
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("returns 429 with Retry-After when Redis reports the mutation limit exceeded", async () => {
    vi.doMock("@upstash/redis", () => ({
      Redis: class { constructor(_options: unknown) {} },
    }));
    vi.doMock("@upstash/ratelimit", () => ({
      Ratelimit: class {
        static slidingWindow() { return {}; }
        async limit() { return { success: false, reset: Date.now() + 5_000 }; }
      },
    }));

    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("private-profile-id:admin:payout:execute", "mutation");
    expect(res?.status).toBe(429);
    expect(Number(res?.headers.get("retry-after"))).toBeGreaterThan(0);
    const body = await res!.text();
    expect(body).not.toContain("private-profile-id");
    expect(body).not.toContain("admin:payout:execute");
  });

  it("returns 503 rather than allowing a sensitive mutation when Redis throws", async () => {
    vi.doMock("@upstash/redis", () => ({
      Redis: class { constructor(_options: unknown) {} },
    }));
    vi.doMock("@upstash/ratelimit", () => ({
      Ratelimit: class {
        static slidingWindow() { return {}; }
        async limit() { throw new Error("redis connection diagnostic must not escape"); }
      },
    }));

    const enforceRateLimit = await importFresh();
    const res = await enforceRateLimit("private-profile-id:finance:refund:process", "mutation");
    expect(res?.status).toBe(503);
    const body = await res!.text();
    expect(body).not.toContain("redis connection diagnostic");
    expect(body).not.toContain("private-profile-id");
  });

  it("keeps the documented read-tier fail-open behavior when Redis throws", async () => {
    vi.doMock("@upstash/redis", () => ({
      Redis: class { constructor(_options: unknown) {} },
    }));
    vi.doMock("@upstash/ratelimit", () => ({
      Ratelimit: class {
        static slidingWindow() { return {}; }
        async limit() { throw new Error("redis unavailable"); }
      },
    }));

    const enforceRateLimit = await importFresh();
    await expect(enforceRateLimit("private-profile-id:student:overview", "read")).resolves.toBeNull();
  });
});
