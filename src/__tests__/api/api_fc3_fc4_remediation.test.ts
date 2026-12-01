/**
 * FC-3 / FC-4 Remediation — regression tests.
 *
 * FC-3 (unchecked supporting-query errors) — 6 sites across 4 routes:
 *   - student/conversations: conversation_read_state, messages(last), messages(unread)
 *   - student/reviews/eligible: reviews lookup
 *   - landlord/agents: property_ownerships ownership lookup
 *   - landlord/reviews: property_ownerships ownership filter
 *
 * FC-4 (landlord/finance/ledger validation-as-success) — query-param validation
 * failure must return 400 `validation_failed`, not a 200 empty list.
 *
 * Per confirmed path:
 *   - a DB/query error on a *supporting* query returns 500 `internal_error`
 *     (not a partial/misleading 200);
 *   - the response does NOT expose the raw DB/PostgREST message;
 *   - the underlying error is logged server-side (console.error with route tag);
 *   - a successful query returning zero/empty still returns a legitimate 200;
 *   - existing authorization remains intact (denial → 403);
 *   - (FC-4) invalid ledger query input → 400 `validation_failed` with details;
 *   - (FC-4) valid ledger query input → 200 (existing behavior preserved).
 *
 * Conventions mirror `api_final_silent_error_remediation.test.ts` exactly
 * (same mocks, `wireFrom`/`makeChain`/`assertNoDbLeak` helpers). No real
 * database, no live providers, no writes.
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
// FC-3 — student/conversations (3 supporting queries)
// ===========================================================================
describe("FC-3 student/conversations — supporting-query errors → 500", () => {
  const url = "http://localhost/api/v1/student/conversations";
  const imp = "@/app/api/v1/student/conversations/route";
  // A conversations row so the supporting queries are reached.
  const convs = [{ id: "c1", type: "property_inquiry", subject: "s", property_id: "p1", created_at: "t", updated_at: "t", properties: { id: "p1", name: "n", slug: "sl" } }];

  it("read-state query error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({
      conversations: { data: convs, error: null },
      conversation_read_state: { data: null, error: DB_ERR },
      messages: { data: [], error: null },
    });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("student/conversations"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("last-message query error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    // read-state succeeds; the FIRST messages call (last-message, ordered desc) errors.
    // Both messages queries hit the same table mock; wire it to error.
    wireFrom({
      conversations: { data: convs, error: null },
      conversation_read_state: { data: [{ conversation_id: "c1", last_read_at: "t0" }], error: null },
      messages: { data: null, error: DB_ERR },
    });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("student/conversations"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("unread-count query error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    // To isolate the third (unread) query we cannot distinguish the two `messages`
    // calls by table alone. We assert the route returns 500 whenever ANY messages
    // query errors — covered by the last-message case above. For the unread-count
    // path specifically, wire messages to error on the second invocation only:
    // first call (last-message) returns [], second call (unread) errors.
    let messagesCalls = 0;
    mockClient.from = vi.fn((table: string) => {
      const cap = { cols: "", head: false, count: false, rangeCalls: [] as number[] };
      capByTable[table] = cap;
      let result: { data?: unknown; count?: number; error?: unknown };
      if (table === "messages") {
        messagesCalls += 1;
        result = messagesCalls === 1 ? { data: [], error: null } : { data: null, error: DB_ERR };
      } else if (table === "conversations") {
        result = { data: convs, error: null };
      } else if (table === "conversation_read_state") {
        result = { data: [{ conversation_id: "c1", last_read_at: "t0" }], error: null };
      } else {
        result = { data: null, count: 0, error: null };
      }
      return makeChain(result, cap);
    }) as typeof mockClient.from;
    const r = await mod.GET();
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("student/conversations"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("all supporting queries succeed (empty) → 200 []", async () => {
    const mod = await import(imp);
    wireFrom({
      conversations: { data: convs, error: null },
      conversation_read_state: { data: [], error: null },
      messages: { data: [], error: null },
    });
    const r = await mod.GET();
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(Array.isArray(body.data)).toBe(true);
    expect((body.data as unknown[]).length).toBe(1);
  });

  it("primary conversations query error → 500 (FC-2, unchanged)", async () => {
    const mod = await import(imp);
    wireFrom({ conversations: { data: null, error: DB_ERR } });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    expect((await assertNoDbLeak(r)).error?.code).toBe("internal_error");
  });

  it("auth denial → 403 (student.messaging.read)", async () => {
    const mod = await import(imp);
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await mod.GET();
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("student.messaging.read");
  });
});

// ===========================================================================
// FC-3 — student/reviews/eligible (reviews lookup)
// ===========================================================================
describe("FC-3 student/reviews/eligible — reviews lookup error → 500", () => {
  const url = "http://localhost/api/v1/student/reviews/eligible";
  const imp = "@/app/api/v1/student/reviews/eligible/route";
  const bookings = [{ id: "b1", reference: "r1", property_id: "p1", status: "completed", check_in_date: "d", check_out_date: "d", properties: { id: "p1", name: "n", slug: "sl" } }];

  it("reviews lookup error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({
      bookings: { data: bookings, error: null },
      reviews: { data: null, error: DB_ERR },
    });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("student/reviews/eligible"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("reviews lookup succeeds (empty) → 200 with all bookings eligible", async () => {
    const mod = await import(imp);
    wireFrom({
      bookings: { data: bookings, error: null },
      reviews: { data: [], error: null },
    });
    const r = await mod.GET();
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect((body.data as unknown[]).length).toBe(1);
  });

  it("no eligible bookings → 200 [] (short-circuits before reviews lookup)", async () => {
    const mod = await import(imp);
    wireFrom({ bookings: { data: [], error: null } });
    const r = await mod.GET();
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toEqual([]);
  });

  it("auth denial → 403 (student.reviews.submit)", async () => {
    const mod = await import(imp);
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await mod.GET();
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("student.reviews.submit");
  });
});

// ===========================================================================
// FC-3 — landlord/agents (ownership lookup)
// ===========================================================================
describe("FC-3 landlord/agents — ownership lookup error → 500", () => {
  const url = "http://localhost/api/v1/landlord/agents";
  const imp = "@/app/api/v1/landlord/agents/route";

  it("ownership lookup error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({
      property_ownerships: { data: null, error: DB_ERR },
      property_agent_assignments: { data: [{ id: "a1" }], error: null },
    });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("landlord/agents"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("ownership lookup succeeds (empty) → 200 [] (landlord owns no properties)", async () => {
    const mod = await import(imp);
    wireFrom({ property_ownerships: { data: [], error: null } });
    const r = await mod.GET();
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toEqual([]);
  });

  it("ownership + assignments succeed → 200 with assignments", async () => {
    const mod = await import(imp);
    wireFrom({
      property_ownerships: { data: [{ property_id: "p1" }], error: null },
      property_agent_assignments: { data: [{ id: "a1", property_id: "p1" }], error: null },
    });
    const r = await mod.GET();
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toHaveLength(1);
  });

  it("assignments query error → 500 (FC-2, unchanged)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({
      property_ownerships: { data: [{ property_id: "p1" }], error: null },
      property_agent_assignments: { data: null, error: DB_ERR },
    });
    const r = await mod.GET();
    expect(r.status).toBe(500);
    expect((await assertNoDbLeak(r)).error?.code).toBe("internal_error");
    spy.mockRestore();
  });

  it("auth denial → 403 (landlord.agents.read_assigned)", async () => {
    const mod = await import(imp);
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await mod.GET();
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("landlord.agents.read_assigned");
  });
});

// ===========================================================================
// FC-3 — landlord/reviews (ownership filter)
// ===========================================================================
describe("FC-3 landlord/reviews — ownership filter error → 500", () => {
  const url = "http://localhost/api/v1/landlord/reviews";
  const imp = "@/app/api/v1/landlord/reviews/route";
  const reviews = [{ id: "rv1", property_id: "p1", booking_id: "b1", student_id: "s1", rating: 5, title: "t", body: "b", status: "published", created_at: "t", updated_at: "t", properties: { id: "p1", name: "n", slug: "sl" }, review_responses: [] }];

  it("ownership filter error → 500 internal_error, no leak, logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({
      reviews: { data: reviews, error: null },
      property_ownerships: { data: null, error: DB_ERR },
    });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await assertNoDbLeak(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.data).toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("landlord/reviews"), expect.objectContaining({ code: DB_ERR.code }));
    spy.mockRestore();
  });

  it("ownership filter succeeds → 200 with own-property reviews only", async () => {
    const mod = await import(imp);
    wireFrom({
      reviews: { data: reviews, error: null },
      property_ownerships: { data: [{ property_id: "p1" }], error: null },
    });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(200);
    expect((await jsonBody(r)).data).toHaveLength(1);
  });

  it("reviews list query error → 500 (FC-2, unchanged)", async () => {
    const mod = await import(imp);
    wireFrom({ reviews: { data: null, error: DB_ERR } });
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(500);
    expect((await assertNoDbLeak(r)).error?.code).toBe("internal_error");
  });

  it("auth denial → 403 (landlord.reviews.respond)", async () => {
    const mod = await import(imp);
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await mod.GET(new Request(url) as unknown as Request);
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("landlord.reviews.respond");
  });
});

// ===========================================================================
// FC-4 — landlord/finance/ledger validation
// ===========================================================================
describe("FC-4 landlord/finance/ledger — validation failure → 400", () => {
  const imp = "@/app/api/v1/landlord/finance/ledger/route";

  it("invalid page (0) → 400 validation_failed with details (was 200 ok([]))", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger?page=0") as unknown as Request);
    expect(r.status).toBe(400);
    const body = await jsonBody(r);
    expect(body.error?.code).toBe("validation_failed");
    expect(body.data).toBeUndefined();
    expect(Array.isArray(body.error?.details)).toBe(true);
    expect(spy).not.toHaveBeenCalled(); // validation failure is not a server error
    spy.mockRestore();
  });

  it("invalid per_page (0) → 400 validation_failed", async () => {
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger?per_page=0") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("validation_failed");
  });

  it("per_page over max (51) → 400 validation_failed", async () => {
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger?per_page=51") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("validation_failed");
  });

  it("non-numeric page → 400 validation_failed", async () => {
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger?page=abc") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("validation_failed");
  });

  it("unknown query param → 400 validation_failed (.strict())", async () => {
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger?bogus=1") as unknown as Request);
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("validation_failed");
  });

  it("valid defaults (no params) → 200 with pagination", async () => {
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 0, error: null } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual([]);
    expect(body.meta?.pagination?.page).toBe(1);
    expect(body.meta?.pagination?.perPage).toBe(20);
    expect(body.meta?.pagination?.total).toBe(0);
  });

  it("valid page=2&per_page=10 → 200 with correct range + pagination", async () => {
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: [], count: 42, error: null } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger?page=2&per_page=10") as unknown as Request);
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.meta?.pagination?.page).toBe(2);
    expect(body.meta?.pagination?.perPage).toBe(10);
    expect(body.meta?.pagination?.total).toBe(42);
    expect(capByTable["financial_ledger_entries"]?.rangeCalls[0]).toBe(10); // (2-1)*10
  });

  it("DB error on ledger query → 500 internal_error (FC-2, unchanged)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import(imp);
    wireFrom({ financial_ledger_entries: { data: null, count: 0, error: DB_ERR } });
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger") as unknown as Request);
    expect(r.status).toBe(500);
    expect((await assertNoDbLeak(r)).error?.code).toBe("internal_error");
    spy.mockRestore();
  });

  it("auth denial → 403 (landlord.finance.read_own)", async () => {
    const mod = await import(imp);
    vi.mocked(requirePermissionHolder).mockImplementationOnce(denyPermission as never);
    const r = await mod.GET(new Request("http://localhost/api/v1/landlord/finance/ledger") as unknown as Request);
    expect(r.status).toBe(403);
    expect(requirePermissionHolder).toHaveBeenCalledWith("landlord.finance.read_own");
  });
});
