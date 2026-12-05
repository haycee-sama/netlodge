/**
 * API-3 GAP-7 — security-drift cron remediation tests.
 * ===========================================================================
 * Covers the five required scenarios from the Chief Engineer's remediation
 * directive §2:
 *   1. correct RLS state (no drift reported, status completed, rls_check_ran true)
 *   2. missing or disabled RLS on a critical table (drift reported)
 *   3. database query failure (RLS check could not run → 500 check_failed,
 *      no silent success, safe response)
 *   4. authentication failure (401, no check performed)
 *   5. safe error responses (no raw DB error, no schema internals, no
 *      credentials in the HTTP body)
 *
 * P7-R1 regression coverage:
 *   F2 — correlation id is bound to the logger and echoed on EVERY response
 *        path (401, 500, 200), both as the `x-correlation-id` response header
 *        and as a `correlationId` field in the JSON body.
 *   F3 — the cron secret is compared with `crypto.timingSafeEqual`: valid
 *        secret authenticates; wrong secret, missing secret, empty secret,
 *        and a different-length supplied secret all return 401.
 *
 * No real database. `pg` and the Supabase service client are mocked. The
 * logger is mocked to assert structured failure logging. CRON_SECRET is a
 * SYNTHETIC value (clearly fake).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

// Synthetic, clearly-fake cron secret. Never a real credential.
const SYNTHETIC_CRON_SECRET = "synthetic-cron-secret-for-unit-tests-only";

// Synthetic correlation id used by the mocked resolver so header/body
// assertions are deterministic. Clearly fake.
const SYNTHETIC_CORRELATION_ID = "synthetic-cid-0000000000000000";

// --- Mocks (hoisted) --------------------------------------------------------

// Correlation module: deterministic id + the real header constant value.
vi.mock("@/lib/api/correlation", () => ({
  CORRELATION_ID_HEADER: "x-correlation-id",
  resolveCorrelationId: vi.fn(() => SYNTHETIC_CORRELATION_ID),
}));

// Job logger: capture calls so we can assert structured failure logging, and
// expose `correlationId` exactly like the real createJobLogger wrapper does.
const loggerCaptured: { level: string; msg: string; data: Record<string, unknown> }[] = [];
vi.mock("@/lib/api/job-logger", () => ({
  createJobLogger: vi.fn((_job: string, _incoming?: unknown) => ({
    correlationId: SYNTHETIC_CORRELATION_ID,
    info: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "info", msg, data: data ?? {} }),
    error: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "error", msg, data: data ?? {} }),
    warn: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "warn", msg, data: data ?? {} }),
    debug: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "debug", msg, data: data ?? {} }),
  })),
}));

// `pg` is NOT mocked at the module level — instead the rls-drift module's
// internal Pool is replaced per-test via __setPoolForTesting(buildMockPool())
// in beforeEach. This avoids the singleton-pool caching problem and keeps
// each test's pool state isolated.

// Per-test pool state, read by buildMockPool()'s connect/query closures.
type Row = { table_name: string; rls_enabled: boolean };
const mockPoolState: {
  rows: Row[];
  connectError: Error | null;
  queryError: Error | null;
} = { rows: [], connectError: null, queryError: null };

// Supabase service client — controllable per test via svcState.
// svcState is hoisted so the hoisted vi.mock factory can safely reference it
// (vi.mock factories run before top-level `const` initialization). The mock
// builds a fresh thenable chain per `from(table)` call so two chains from
// different tables resolve independently.
const svcState = vi.hoisted(() => ({
  notificationOutboxCount: 0,
  notificationOutboxError: null as Error | null,
  unallocatedBookingsCount: 0,
  unallocatedBookingsError: null as Error | null,
}));

function resolveForTable(
  t: string,
): Promise<{ count: number; error: null }> {
  if (t === "notification_outbox") {
    if (svcState.notificationOutboxError)
      return Promise.reject(svcState.notificationOutboxError);
    return Promise.resolve({
      count: svcState.notificationOutboxCount,
      error: null,
    });
  }
  if (t === "bookings") {
    if (svcState.unallocatedBookingsError)
      return Promise.reject(svcState.unallocatedBookingsError);
    return Promise.resolve({
      count: svcState.unallocatedBookingsCount,
      error: null,
    });
  }
  return Promise.resolve({ count: 0, error: null });
}

function makeBuilder(t: string): any {
  // Each builder step is itself a thenable, so `await` resolves to
  // { count, error } no matter which method is terminal in the chain.
  return {
    then: (res: any, rej: any) => resolveForTable(t).then(res, rej),
    select: () => makeBuilder(t),
    eq: () => makeBuilder(t),
    lt: () => makeBuilder(t),
    in: () => makeBuilder(t),
    not: () => makeBuilder(t),
  };
}

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    // Capture the table per `from(table)` call.
    from: (table: string) => ({ select: () => makeBuilder(table) }),
  }),
}));

// Import AFTER mocks are in place.
import { GET } from "@/app/api/cron/security-drift/route";
import { __setPoolForTesting } from "@/lib/api/rls-drift";

function authedRequest(): Request {
  return new Request("http://localhost/api/cron/security-drift", {
    headers: {
      "x-vercel-cron-auth": `Bearer ${SYNTHETIC_CRON_SECRET}`,
    },
  });
}

function unauthedRequest(): Request {
  return new Request("http://localhost/api/cron/security-drift");
}

beforeEach(() => {
  loggerCaptured.length = 0;
  mockPoolState.rows = [];
  mockPoolState.connectError = null;
  mockPoolState.queryError = null;
  svcState.notificationOutboxCount = 0;
  svcState.notificationOutboxError = null;
  svcState.unallocatedBookingsCount = 0;
  svcState.unallocatedBookingsError = null;
  process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
  process.env.PAYOUTS_ENABLED = "false";
  process.env.DATABASE_URL = "postgresql://synthetic:synthetic@localhost/synthetic";
  // Reset the rls-drift module's cached pool so each test gets a fresh Pool
  // (the pg mock factory closes over mockPoolState, which we mutate per test).
  __setPoolForTesting(buildMockPool());
});

/** Build a fresh pg Pool mock whose connect/query read the current mockPoolState. */
function buildMockPool(): any {
  const client = {
    query: async () => {
      if (mockPoolState.queryError) throw mockPoolState.queryError;
      return { rows: mockPoolState.rows };
    },
    release: () => {},
  };
  return {
    connect: async () => {
      if (mockPoolState.connectError) throw mockPoolState.connectError;
      return client;
    },
    end: async () => {},
  };
}

afterEach(() => {
  // Restore env; do not leave the synthetic secret lying around.
  delete process.env.CRON_SECRET;
  delete process.env.PAYOUTS_ENABLED;
  delete process.env.DATABASE_URL;
});

describe("API-3 GAP-7 security-drift — 4. authentication failure", () => {
  it("returns 401 and does not run any check when CRON_SECRET is missing", async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(unauthedRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
    // No checks ran.
    expect(loggerCaptured).toHaveLength(0);
  });

  it("returns 401 when the bearer token is wrong", async () => {
    process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
    const req = new Request("http://localhost/api/cron/security-drift", {
      headers: { "x-vercel-cron-auth": "Bearer wrong-secret" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });
});

describe("API-3 GAP-7 security-drift — 1. correct RLS state (no drift)", () => {
  it("reports status completed with rls_check_ran true when all critical tables have RLS enabled", async () => {
    // All critical tables exist with RLS enabled.
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    mockPoolState.rows = CRITICAL_TABLES.map((t) => ({
      table_name: t,
      rls_enabled: true,
    }));

    const res = await GET(authedRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("completed");
    expect(body.rls_check_ran).toBe(true);
    expect(body.drift_count).toBe(0);
    expect(body.drift_issues).toEqual([]);
    expect(body.payouts_enabled).toBe(false);
    expect(body.stuck_notifications).toBe(0);
    expect(body.unallocated_bookings).toBe(0);
    // An info log was emitted on completion.
    expect(loggerCaptured.some((l) => l.level === "info")).toBe(true);
  });
});

describe("API-3 GAP-7 security-drift — 2. missing or disabled RLS", () => {
  it("reports drift when a critical table has RLS disabled", async () => {
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    mockPoolState.rows = CRITICAL_TABLES.map((t) => ({
      table_name: t,
      rls_enabled: t !== "bookings", // bookings has RLS disabled
    }));

    const res = await GET(authedRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("completed");
    expect(body.rls_check_ran).toBe(true);
    expect(body.drift_count).toBe(1);
    expect(body.drift_issues).toEqual([
      'RLS disabled on critical table "bookings"',
    ]);
  });

  it("reports drift when a critical table is missing from the schema", async () => {
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    // Omit `audit_logs` entirely (missing table).
    mockPoolState.rows = CRITICAL_TABLES.filter((t) => t !== "audit_logs").map(
      (t) => ({ table_name: t, rls_enabled: true }),
    );

    const res = await GET(authedRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.drift_count).toBe(1);
    expect(body.drift_issues).toEqual([
      'Critical table "audit_logs" is missing from the public schema',
    ]);
  });

  it("aggregates RLS drift with the other checks (payouts, stuck notifications, unallocated)", async () => {
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    mockPoolState.rows = CRITICAL_TABLES.map((t) => ({
      table_name: t,
      rls_enabled: t !== "reviews",
    }));
    process.env.PAYOUTS_ENABLED = "true";
    svcState.notificationOutboxCount = 3;
    svcState.unallocatedBookingsCount = 2;

    const res = await GET(authedRequest());
    const body = await res.json();
    expect(body.drift_count).toBe(4);
    expect(body.drift_issues).toContain(
      'RLS disabled on critical table "reviews"',
    );
    expect(body.drift_issues).toContain(
      "PAYOUTS_ENABLED is true — should be false until payout readiness is verified",
    );
    expect(body.drift_issues).toContain(
      "3 notification outbox events stuck in processing with expired lease",
    );
    expect(body.drift_issues).toContain(
      "2 confirmed bookings without financial allocation",
    );
    expect(body.payouts_enabled).toBe(true);
    expect(body.stuck_notifications).toBe(3);
    expect(body.unallocated_bookings).toBe(2);
  });
});

describe("API-3 GAP-7 security-drift — 3. database query failure (no silent success)", () => {
  it("returns 500 check_failed when DATABASE_URL is unset", async () => {
    delete process.env.DATABASE_URL;
    __setPoolForTesting(null); // no pool → no_database_url path
    const res = await GET(authedRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.status).toBe("check_failed");
    expect(body.rls_check_ran).toBe(false);
    expect(body.check_failed_reason).toBe("no_database_url");
    expect(body.drift_issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining("RLS-drift catalog check could not run"),
      ]),
    );
    // Structured error logged server-side.
    expect(
      loggerCaptured.some(
        (l) =>
          l.level === "error" &&
          l.data.code === "security_drift.rls_check_failed",
      ),
    ).toBe(true);
  });

  it("returns 500 check_failed when the pg connection fails", async () => {
    mockPoolState.connectError = new Error(
      "connect ECONNREFUSED 127.0.0.1:5432 (synthetic)",
    );
    const res = await GET(authedRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.status).toBe("check_failed");
    expect(body.rls_check_ran).toBe(false);
    expect(body.check_failed_reason).toBe("connection_failed");
  });

  it("returns 500 check_failed when the catalog query fails", async () => {
    mockPoolState.queryError = new Error("synthetic catalog query failure");
    const res = await GET(authedRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.status).toBe("check_failed");
    expect(body.rls_check_ran).toBe(false);
    expect(body.check_failed_reason).toBe("query_failed");
  });

  it("still runs the other checks and reports their state alongside the RLS failure", async () => {
    delete process.env.DATABASE_URL;
    __setPoolForTesting(null); // no pool → no_database_url path
    svcState.notificationOutboxCount = 5;
    const res = await GET(authedRequest());
    const body = await res.json();
    expect(body.status).toBe("check_failed");
    expect(body.rls_check_ran).toBe(false);
    expect(body.stuck_notifications).toBe(5);
    expect(body.drift_issues).toContain(
      "5 notification outbox events stuck in processing with expired lease",
    );
  });

  it("does not report status completed when the RLS check could not run", async () => {
    delete process.env.DATABASE_URL;
    __setPoolForTesting(null); // no pool → no_database_url path
    const res = await GET(authedRequest());
    const body = await res.json();
    expect(body.status).not.toBe("completed");
  });
});

describe("API-3 GAP-7 security-drift — 5. safe error responses (no leakage)", () => {
  it("never includes raw DB error text, query text, or connection string in the body", async () => {
    // Plant sensitive-looking markers in the failure reasons.
    mockPoolState.queryError = new Error(
      "SECRET postgresql://real-user:real-password@prod-host/real-db SELECT * FROM pg_catalog",
    );
    const res = await GET(authedRequest());
    const bodyText = JSON.stringify(await res.json());
    // None of these sensitive substrings may appear in the HTTP response body.
    expect(bodyText).not.toContain("real-user");
    expect(bodyText).not.toContain("real-password");
    expect(bodyText).not.toContain("prod-host");
    expect(bodyText).not.toContain("real-db");
    expect(bodyText).not.toContain("SELECT *");
    expect(bodyText).not.toContain("pg_catalog");
    expect(bodyText).not.toContain("postgresql://");
  });

  it("uses only the stable failure-reason code in the body", async () => {
    delete process.env.DATABASE_URL;
    __setPoolForTesting(null); // no pool → no_database_url path
    const res = await GET(authedRequest());
    const body = await res.json();
    expect(body.check_failed_reason).toBe("no_database_url");
    // The body's drift issue references only the stable reason code, not the
    // underlying error.
    expect(body.drift_issues.join(" ")).toContain("no_database_url");
  });

  it("gracefully handles a failure in the secondary (outbox) query without crashing the route", async () => {
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    mockPoolState.rows = CRITICAL_TABLES.map((t) => ({
      table_name: t,
      rls_enabled: true,
    }));
    svcState.notificationOutboxError = new Error("synthetic outbox failure");
    const res = await GET(authedRequest());
    expect(res.status).toBe(200); // RLS check ran; outbox failure is reported as drift
    const body = await res.json();
    expect(body.rls_check_ran).toBe(true);
    expect(body.drift_issues).toContain(
      "Stuck-notification count query failed — state unverified",
    );
    expect(
      loggerCaptured.some(
        (l) =>
          l.level === "error" &&
          l.data.code === "security_drift.stuck_notifications_failed",
      ),
    ).toBe(true);
  });
});

// ===========================================================================
// P7-R1 F2 (corrected) — correlation-id response HEADER on every path, with
// the original pre-P7 JSON body shapes preserved (no correlationId field in
// the body). The id must appear as the `x-correlation-id` RESPONSE HEADER on
// the 401, 500 and 200 paths; the bodies must match the pre-P7 contract.
// ===========================================================================
describe("P7-R1 F2 (corrected) — correlation header on every path, original bodies restored", () => {
  it("sets the x-correlation-id header on 401 and keeps the original { error } body", async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(unauthedRequest());
    expect(res.status).toBe(401);
    expect(res.headers.get("x-correlation-id")).toBe(SYNTHETIC_CORRELATION_ID);
    const body = await res.json();
    // Original pre-P7 shape: exactly { error: "Unauthorized" }.
    expect(body).toEqual({ error: "Unauthorized" });
    expect(body.correlationId).toBeUndefined();
  });

  it("sets the x-correlation-id header on 500 and keeps the original check_failed body", async () => {
    delete process.env.DATABASE_URL;
    __setPoolForTesting(null); // no pool → no_database_url path
    const res = await GET(authedRequest());
    expect(res.status).toBe(500);
    expect(res.headers.get("x-correlation-id")).toBe(SYNTHETIC_CORRELATION_ID);
    const body = await res.json();
    // Original pre-P7 check_failed envelope — no correlationId field.
    expect(body.status).toBe("check_failed");
    expect(body.rls_check_ran).toBe(false);
    expect(body.check_failed_reason).toBe("no_database_url");
    expect(body.drift_issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining("RLS-drift catalog check could not run"),
      ]),
    );
    expect(body).not.toHaveProperty("correlationId");
  });

  it("sets the x-correlation-id header on 200 and keeps the original completed body", async () => {
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    mockPoolState.rows = CRITICAL_TABLES.map((t) => ({
      table_name: t,
      rls_enabled: true,
    }));
    const res = await GET(authedRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get("x-correlation-id")).toBe(SYNTHETIC_CORRELATION_ID);
    const body = await res.json();
    // Original pre-P7 completed envelope — no correlationId field.
    expect(body.status).toBe("completed");
    expect(body.rls_check_ran).toBe(true);
    expect(body.drift_count).toBe(0);
    expect(body.drift_issues).toEqual([]);
    expect(body.payouts_enabled).toBe(false);
    expect(body.stuck_notifications).toBe(0);
    expect(body.unallocated_bookings).toBe(0);
    expect(body).not.toHaveProperty("correlationId");
  });

  it("binds the same correlation id onto the structured logger", async () => {
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    mockPoolState.rows = CRITICAL_TABLES.map((t) => ({
      table_name: t,
      rls_enabled: true,
    }));
    await GET(authedRequest());
    // The correlation id is bound inside createJobLogger (mocked) — assert the
    // logger was invoked with the resolved id, proving the binding path is
    // wired even though the id no longer appears in the JSON body.
    const { createJobLogger } = await import("@/lib/api/job-logger");
    expect(createJobLogger).toHaveBeenCalledWith(
      "cron/security-drift",
      SYNTHETIC_CORRELATION_ID,
    );
  });
});

// ===========================================================================
// P7-R1 F3 (corrected) — FIXED-LENGTH constant-time cron-secret comparison.
//
// The corrected `authenticate` hashes BOTH the supplied value and the
// configured secret with SHA-256 (fixed 32-byte digest) and compares the two
// digests with `crypto.timingSafeEqual`. This removes the length-dependent
// early exit of the previous length-then-timingSafeEqual design: there is no
// `length !== length` branch, so the comparison is fully constant-time. A
// length-guarded raw-buffer `timingSafeEqual` would NOT be constant-time and
// is deliberately not used.
//
// Coverage (all 7 required cases): correct secret authenticates; an
// incorrect secret (same length OR different length) is rejected; a missing
// OR empty supplied value is rejected; a missing OR empty configured secret
// is rejected. The unauthorized contract (401) is preserved in every case.
// ===========================================================================
describe("P7-R1 F3 (corrected) — fixed-length constant-time cron-secret comparison", () => {
  it("authenticates when the supplied bearer token matches the configured secret", async () => {
    const { CRITICAL_TABLES } = await import("@/lib/api/rls-drift");
    mockPoolState.rows = CRITICAL_TABLES.map((t) => ({
      table_name: t,
      rls_enabled: true,
    }));
    const res = await GET(authedRequest());
    expect(res.status).toBe(200); // authenticated → checks ran
  });

  it("rejects (401) an incorrect secret of the SAME length", async () => {
    process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
    const req = new Request("http://localhost/api/cron/security-drift", {
      // Same length as SYNTHETIC_CRON_SECRET, different content.
      headers: { "x-vercel-cron-auth": "Bearer synthetic-cron-secret-for-unit-tests-XXXX" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("rejects (401) an incorrect secret of a DIFFERENT length", async () => {
    process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
    const req = new Request("http://localhost/api/cron/security-drift", {
      headers: { "x-vercel-cron-auth": "Bearer short" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("rejects (401) when no supplied secret is provided (header absent)", async () => {
    process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
    const res = await GET(unauthedRequest());
    expect(res.status).toBe(401);
  });

  it("rejects (401) when the supplied secret is empty", async () => {
    process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
    const req = new Request("http://localhost/api/cron/security-drift", {
      headers: { "x-vercel-cron-auth": "Bearer " },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("rejects (401) when no configured secret is set (CRON_SECRET unset)", async () => {
    delete process.env.CRON_SECRET;
    const req = new Request("http://localhost/api/cron/security-drift", {
      headers: { "x-vercel-cron-auth": `Bearer ${SYNTHETIC_CRON_SECRET}` },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("rejects (401) when the configured secret is empty", async () => {
    process.env.CRON_SECRET = "";
    const req = new Request("http://localhost/api/cron/security-drift", {
      headers: { "x-vercel-cron-auth": `Bearer ${SYNTHETIC_CRON_SECRET}` },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("does not log the secret, digest, or any derived material on rejection", async () => {
    process.env.CRON_SECRET = SYNTHETIC_CRON_SECRET;
    const req = new Request("http://localhost/api/cron/security-drift", {
      headers: { "x-vercel-cron-auth": "Bearer wrong-secret" },
    });
    loggerCaptured.length = 0;
    await GET(req);
    // No log line is emitted on the auth-rejection path (the logger is only
    // created after auth succeeds), and no captured line may contain the
    // secret. (The digest is never assigned to a logged field.)
    for (const l of loggerCaptured) {
      const serialized = JSON.stringify(l);
      expect(serialized).not.toContain(SYNTHETIC_CRON_SECRET);
      expect(serialized).not.toContain("digest");
    }
  });
});
