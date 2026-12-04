/**
 * API Final Silent-Error Remediation — regression tests for the 13 query-error
 * paths closed in this batch (the routes surfaced by the API-2 final
 * consistency scan's wider sweep).
 *
 * Per confirmed path:
 *   - a DB/query error returns 500 `internal_error` (not a 200 empty/zero list);
 *   - the response does NOT expose the raw DB/PostgREST message;
 *   - the underlying error is logged server-side (console.error with route tag);
 *   - a successful query returning zero rows still returns a legitimate 200;
 *   - existing authorization remains intact (denial → 403).
 *
 * Conventions mirror `api2_batch6_consistency.test.ts` and
 * `api2_final_consistency_remediation.test.ts` exactly (same mocks, helpers).
 * No real database, no live providers, no writes.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock("@/lib/cloudinary/server", () => ({
  verifyCloudinaryAsset: vi.fn(async () => ({ data: null, error: null })),
  BUCKET_CONFIG: { "message-attachments": { allowedMimeTypes: ["image/png"], maxSizeBytes: 5_000_000 } },
}));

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
 * Build a query chain whose terminal result is fixed. .eq/.in/.order/.range/
 * .limit/.ilike/.or are no-ops returning self; .single/.maybeSingle return a
 * fresh chain with the same result.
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

/** Wire `mockClient.rpc` to return a fixed { data, error } for any rpc name. */
function wireRpc(result: { data?: unknown; error?: unknown }) {
  mockClient.rpc = vi.fn(async () => result) as typeof mockClient.rpc;
}

beforeEach(() => {
  for (const k of Object.keys(capByTable)) delete capByTable[k];
  mockClient = { from: vi.fn(() => makeChain({ data: [], count: 0, error: null }, { cols: "", head: false, count: false, rangeCalls: [] })), rpc: vi.fn(async () => ({ data: null, error: null })) };
  vi.mocked(requirePermissionHolder).mockClear();
  vi.mocked(requirePermissionHolder).mockImplementation((async () => MOCK_AUTH) as never);
  vi.mocked(requireAccountActiveHolder).mockClear();
  vi.mocked(requireAccountActiveHolder).mockImplementation((async () => MOCK_AUTH) as never);
});

import { requirePermission, requireAccountActive } from "@/lib/auth/authorization";
import { setLogDestination } from "@/lib/api/logger";
const requirePermissionHolder = requirePermission;
const requireAccountActiveHolder = requireAccountActive;

interface JsonBody {
  data?: unknown;
  meta?: { pagination?: { page: number; perPage: number; total: number }; summary?: Record<string, number> };
  error?: { code: string; message: string; correlationId?: string; details?: unknown };
}
function jsonBody(r: Response) {
  return r.json() as Promise<JsonBody>;
}

const DB_ERR = { code: "XX000", message: "relation does_not_exist boom" };

/** Read body once as text, assert no DB leak, return parsed body. */
async function assertNoDbLeak(r: Response): Promise<JsonBody> {
  const text = await r.text();
  expect(text).not.toContain(DB_ERR.message);
  expect(text).not.toContain(DB_ERR.code);
  const body = JSON.parse(text) as JsonBody;
  expect(body.error?.message).not.toContain("boom");
  expect(body.error?.message).not.toContain("XX000");
  return body;
}

/**
 * Run the per-path error + no-leak + log assertions for a single-table GET
 * route. `table` is the table whose error triggers the swallow; `url` is the
 * request URL; `logTag` is the console.error substring expected.
 *
 * `useLogger` (default false): when true, the route logs via the Pino
 * `logger.error` (the migrated pattern) instead of `console.error`; the
 * assertion captures the Pino output via `setLogDestination` and checks the
 * logTag + that the error was serialized (no raw message leak).
 */
async function runSingleTableErrorCase(opts: { importPath: string; table: string; url: string; logTag: string; useLogger?: boolean }) {
  if (opts.useLogger) {
    // Migrated route: capture Pino output via the test hook.
    const entries: Record<string, unknown>[] = [];
    setLogDestination({
      write(chunk: string) {
        const line = String(chunk).trim();
        if (line) { try { entries.push(JSON.parse(line)); } catch { /* ignore */ } }
      },
    });
    try {
      const mod = await import(opts.importPath);
      wireFrom({ [opts.table]: { data: null, error: DB_ERR } });
      const r = await mod.GET(new Request(opts.url) as unknown as Request);
      expect(r.status).toBe(500);
      const body = await assertNoDbLeak(r);
      expect(body.error?.code).toBe("internal_error");
      expect(body.data).toBeUndefined();
      // The migrated route logs via logger.error(tag, { err, ... }).
      // Assert: at least one entry contains the route tag, and the err was
      // serialized via serializeErr (emits `code`, NOT raw `message`).
      const tagged = entries.find((e) => String(e.msg ?? "").includes(opts.logTag));
      expect(tagged, `expected a log entry tagged "${opts.logTag}"`).toBeDefined();
      const out = JSON.stringify(entries);
      expect(out).toContain(DB_ERR.code); // opaque SQLSTATE IS emitted
      expect(out).not.toContain(DB_ERR.message); // raw message NOT leaked
    } finally {
      setLogDestination(null);
    }
    return;
  }
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const mod = await import(opts.importPath);
  wireFrom({ [opts.table]: { data: null, error: DB_ERR } });
  const r = await mod.GET(new Request(opts.url) as unknown as Request);
  expect(r.status).toBe(500);
  const body = await assertNoDbLeak(r);
  expect(body.error?.code).toBe("internal_error");
  expect(body.data).toBeUndefined();
  expect(spy).toHaveBeenCalledWith(expect.stringContaining(opts.logTag), expect.objectContaining({ code: DB_ERR.code }));
  spy.mockRestore();
}

/** Run the legitimate-empty-success assertion for a single-table GET route. */
async function runSingleTableEmptyCase(opts: { importPath: string; table: string; url: string }) {
  const mod = await import(opts.importPath);
  wireFrom({ [opts.table]: { data: [], count: 0, error: null } });
  const r = await mod.GET(new Request(opts.url) as unknown as Request);
  expect(r.status).toBe(200);
  const body = await jsonBody(r);
  expect(body.data).toEqual([]);
}

/** Run the authorization-denial assertion (uses requireAccountActive unless `perm` is set, then requirePermission). */
async function runAuthDenialCase(opts: { importPath: string; url: string; perm?: string; accountActive?: boolean }) {
  const mod = await import(opts.importPath);
  if (opts.accountActive) {
    vi.mocked(requireAccountActiveHolder).mockImplementationOnce(denyPermission as never);
  } else {
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
  }
  const r = await mod.GET(new Request(opts.url) as unknown as Request);
  expect(r.status).toBe(403);
  if (opts.perm && !opts.accountActive) {
    expect(requirePermissionHolder).toHaveBeenCalledWith(opts.perm);
  }
}

// ===========================================================================
// The 13 reported routes. Each gets: DB-error → 500 (no-leak, logged),
// legitimate empty → 200, and auth denial → 403.
// ===========================================================================

// 1. student/refunds — requireAccountActive, table support_tickets
describe("1. student/refunds — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/student/refunds";
  const imp = "@/app/api/v1/student/refunds/route";
  it("DB error → 500 internal_error, no leak, logged", () => runSingleTableErrorCase({ importPath: imp, table: "support_tickets", url, logTag: "student/refunds", useLogger: true }));
  it("legitimate empty → 200 []", () => runSingleTableEmptyCase({ importPath: imp, table: "support_tickets", url }));
  it("auth denial → 403 (accountActive)", () => runAuthDenialCase({ importPath: imp, url, accountActive: true }));
});

// 2. student/reviews/eligible — requirePermission(student.reviews.submit), table bookings
describe("2. student/reviews/eligible — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/student/reviews/eligible";
  const imp = "@/app/api/v1/student/reviews/eligible/route";
  it("DB error → 500 internal_error, no leak, logged", () => runSingleTableErrorCase({ importPath: imp, table: "bookings", url, logTag: "student/reviews/eligible" }));
  it("legitimate empty → 200 []", () => runSingleTableEmptyCase({ importPath: imp, table: "bookings", url }));
  it("auth denial → 403 (student.reviews.submit)", () => runAuthDenialCase({ importPath: imp, url, perm: "student.reviews.submit" }));
});

// 3. student/conversations/[id]/messages — requirePermission(student.messaging.read), table messages, uuid path param
describe("3. student/conversations/[id]/messages — DB error → 500 (was ok([]))", () => {
  const CID = "00000000-0000-4000-8000-0000000000a1";
  const url = `http://localhost/api/v1/student/conversations/${CID}/messages`;
  const imp = "@/app/api/v1/student/conversations/[id]/messages/route";
  it("DB error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({ messages: { data: null, error: DB_ERR } });
    const r = await mod.GET(new Request(url) as unknown as Request, { params: Promise.resolve({ id: CID }) } as never);
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("student/messages"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });
  it("legitimate empty → 200 []", async () => {
    const mod = await import(imp);
    wireFrom({ messages: { data: [], error: null } });
    const r = await mod.GET(new Request(url) as unknown as Request, { params: Promise.resolve({ id: CID }) } as never);
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toEqual([]);
  });
  it("auth denial → 403 (student.messaging.read)", async () => {
    const mod = await import(imp);
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await mod.GET(new Request(url) as unknown as Request, { params: Promise.resolve({ id: CID }) } as never);
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("student.messaging.read");
  });
});

// 4. student/conversations — requirePermission(student.messaging.read), table conversations
describe("4. student/conversations — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/student/conversations";
  const imp = "@/app/api/v1/student/conversations/route";
  it("DB error → 500 internal_error, no leak, logged", () => runSingleTableErrorCase({ importPath: imp, table: "conversations", url, logTag: "student/conversations" }));
  it("legitimate empty → 200 []", () => runSingleTableEmptyCase({ importPath: imp, table: "conversations", url }));
  it("auth denial → 403 (student.messaging.read)", () => runAuthDenialCase({ importPath: imp, url, perm: "student.messaging.read" }));
});

// 5. student/support/tickets — requireAccountActive, table support_tickets
describe("5. student/support/tickets — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/student/support/tickets";
  const imp = "@/app/api/v1/student/support/tickets/route";
  it("DB error → 500 internal_error, no leak, logged", () => runSingleTableErrorCase({ importPath: imp, table: "support_tickets", url, logTag: "student/support/tickets" }));
  it("legitimate empty → 200 []", () => runSingleTableEmptyCase({ importPath: imp, table: "support_tickets", url }));
  it("auth denial → 403 (accountActive)", () => runAuthDenialCase({ importPath: imp, url, accountActive: true }));
});

// 6. landlord/agents — requirePermission(landlord.agents.read_assigned), uses serviceClient for property_agent_assignments.
//    Note: the ownerships sibling query (data-only) is a separate NEW finding, not fixed here.
describe("6. landlord/agents — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/landlord/agents";
  const imp = "@/app/api/v1/landlord/agents/route";
  it("DB error on assignments → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    // ownerships returns a row so we reach the assignments query; that one errors.
    wireFrom({ property_ownerships: { data: [{ property_id: "p1" }], error: null }, property_agent_assignments: { data: null, error: DB_ERR } });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("landlord/agents"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });
  it("legitimate empty (no owned properties) → 200 []", async () => {
    const mod = await import(imp);
    wireFrom({ property_ownerships: { data: [], error: null } });
    const r = await mod.GET();
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toEqual([]);
  });
  it("auth denial → 403 (landlord.agents.read_assigned)", () => runAuthDenialCase({ importPath: imp, url, perm: "landlord.agents.read_assigned" }));
});

// 7. landlord/reviews — requirePermission(landlord.reviews.respond), table reviews
//    Note: the property_ownerships sibling query (data-only) is a separate NEW finding, not fixed here.
describe("7. landlord/reviews — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/landlord/reviews";
  const imp = "@/app/api/v1/landlord/reviews/route";
  it("DB error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({ reviews: { data: null, error: DB_ERR } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("landlord/reviews"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });
  it("legitimate empty → 200 []", async () => {
    const mod = await import(imp);
    wireFrom({ reviews: { data: [], error: null } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toEqual([]);
  });
  it("auth denial → 403 (landlord.reviews.respond)", () => runAuthDenialCase({ importPath: imp, url, perm: "landlord.reviews.respond" }));
});

// 8. landlord/finance/overview — requirePermission(landlord.finance.read_own), RPC get_user_balance
describe("8. landlord/finance/overview — RPC error → 500 (was ok({zeros}))", () => {
  const url = "http://localhost/api/v1/landlord/finance/overview";
  const imp = "@/app/api/v1/landlord/finance/overview/route";
  it("RPC error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireRpc({ data: null, error: DB_ERR });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    // The old swallow returned { data: { ...zeros... } } with 200.
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("landlord/finance/overview"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });
  it("RPC success with null/zero data → 200 with zero balances (legitimate)", async () => {
    const mod = await import(imp);
    wireRpc({ data: { gross_allocated_kobo: 0, pending_payout_kobo: 0, approved_payout_kobo: 0, paid_kobo: 0, available_kobo: 0 }, error: null });
    const r = await mod.GET();
    expect(r.status).toBe(200);
    const data = (await jsonBody(r)).data as Record<string, number>;
    expect(data.available_kobo).toBe(0);
  });
  it("auth denial → 403 (landlord.finance.read_own)", () => runAuthDenialCase({ importPath: imp, url, perm: "landlord.finance.read_own" }));
});

// 9. landlord/finance/ledger — requirePermission(landlord.finance.read_own), table financial_ledger_entries
describe("9. landlord/finance/ledger — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/landlord/finance/ledger";
  const imp = "@/app/api/v1/landlord/finance/ledger/route";
  it("DB error → 500 internal_error, no leak, logged", () => runSingleTableErrorCase({ importPath: imp, table: "financial_ledger_entries", url, logTag: "landlord/finance/ledger" }));
  it("legitimate empty → 200 [] with pagination", async () => {
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual([]);
    expect(body.meta?.pagination?.total).toBe(0);
  });
  it("auth denial → 403 (landlord.finance.read_own)", () => runAuthDenialCase({ importPath: imp, url, perm: "landlord.finance.read_own" }));
});

// 10. landlord/support/tickets — requireAccountActive, table support_tickets
describe("10. landlord/support/tickets — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/landlord/support/tickets";
  const imp = "@/app/api/v1/landlord/support/tickets/route";
  it("DB error → 500 internal_error, no leak, logged", () => runSingleTableErrorCase({ importPath: imp, table: "support_tickets", url, logTag: "landlord/support/tickets" }));
  it("legitimate empty → 200 []", () => runSingleTableEmptyCase({ importPath: imp, table: "support_tickets", url }));
  it("auth denial → 403 (accountActive)", () => runAuthDenialCase({ importPath: imp, url, accountActive: true }));
});

// 11. agent/payouts — requirePermission(agent.payouts.read_own), table payout_requests
describe("11. agent/payouts — DB error → 500 (was ok([], zeros))", () => {
  const url = "http://localhost/api/v1/agent/payouts";
  const imp = "@/app/api/v1/agent/payouts/route";
  it("DB error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({ payout_requests: { data: null, count: 0, error: DB_ERR } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    // The old swallow returned { data: [], meta.summary: all-zero } with 200.
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("agent/payouts"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });
  it("legitimate empty → 200 [] with zero summary", async () => {
    const mod = await import(imp);
    wireFrom({ payout_requests: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual([]);
    expect(body.meta?.summary?.total_requested_kobo).toBe(0);
  });
  it("auth denial → 403 (agent.payouts.read_own)", () => runAuthDenialCase({ importPath: imp, url, perm: "agent.payouts.read_own" }));
});

// 12. agent/support/tickets — requireAccountActive, table support_tickets
describe("12. agent/support/tickets — DB error → 500 (was ok([]))", () => {
  const url = "http://localhost/api/v1/agent/support/tickets";
  const imp = "@/app/api/v1/agent/support/tickets/route";
  it("DB error → 500 internal_error, no leak, logged", () => runSingleTableErrorCase({ importPath: imp, table: "support_tickets", url, logTag: "agent/support/tickets" }));
  it("legitimate empty → 200 []", () => runSingleTableEmptyCase({ importPath: imp, table: "support_tickets", url }));
  it("auth denial → 403 (accountActive)", () => runAuthDenialCase({ importPath: imp, url, accountActive: true }));
});

// 13. agent/commissions — requirePermission(agent.commissions.read_own), table booking_financial_allocations
describe("13. agent/commissions — DB error → 500 (was ok([], zeros))", () => {
  const url = "http://localhost/api/v1/agent/commissions";
  const imp = "@/app/api/v1/agent/commissions/route";
  it("DB error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({ booking_financial_allocations: { data: null, error: DB_ERR } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("agent/commissions"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });
  it("legitimate empty → 200 [] with zero summary", async () => {
    const mod = await import(imp);
    wireFrom({ booking_financial_allocations: { data: [], error: null } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual([]);
    expect(body.meta?.summary?.total_commissions_kobo).toBe(0);
  });
  it("auth denial → 403 (agent.commissions.read_own)", () => runAuthDenialCase({ importPath: imp, url, perm: "agent.commissions.read_own" }));
});
