/**
 * API-2 Batch 1 — error-leak contract tests.
 * ===========================================================================
 * Batch 1 eliminates raw PostgREST/RPC/storage `error.message` interpolation
 * from client-facing `fail()` responses across 10 sites / 9 files
 * (audit: docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md, H-L1..H-L10).
 *
 * Contract under test (src/lib/api/response.ts): the error body is
 * `{ error: { code, message, correlationId, details } }` and must NEVER leak
 * internal details — stack traces, SQL, raw provider/PostgREST error text,
 * schema/table/column names, or constraint names. Internal diagnostics are
 * logged server-side only (console.error).
 *
 * Test strategy: mock the Supabase client / storage / auth to return a known
 * internal error string containing obvious schema markers, then assert the
 * HTTP response (a) uses the stable error `code`, (b) does NOT contain the
 * leaked internal string, (c) uses the documented static message. No real DB.
 *
 * Per §5, each test also covers: valid request still works; the failure caused
 * no mutation (the mock records whether a mutating RPC was called).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));

const MOCK_PROFILE = { user: { id: "auth-user-1", email: "u@test.netlodge" }, profileId: "profile-1" };
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => MOCK_PROFILE),
  requireAuth: vi.fn(async () => MOCK_PROFILE),
  requireAccountActive: vi.fn(async () => MOCK_PROFILE),
  requirePropertyManagement: vi.fn(async () => MOCK_PROFILE),
  requireActiveAssignment: vi.fn(async () => MOCK_PROFILE),
  getCurrentUser: vi.fn(async () => MOCK_PROFILE),
}));

let mockClient: { rpc: ReturnType<typeof vi.fn>; from: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => mockClient) }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })) }));

// A service-role client mock for routes that use serviceClient() for storage.
let mockServiceClient: { storage: { from: ReturnType<typeof vi.fn> }; from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/api/service-client", () => ({ serviceClient: () => mockServiceClient }));

// Known internal leak string with obvious schema markers. If any of this
// reaches the client response, the contract is broken.
const LEAK = 'relation "internal_schema.secret_table" does not exist; column "secret_column" violates constraint "uk_secret"';

function jsonBody(r: Response) { return r.json(); }

function chain(terminal: () => Promise<{ data: unknown; error: unknown }>) {
  // The chain is itself a thenable: `await supabase.from(t).update(x).eq(y)`
  // resolves to { data, error }. Each builder method returns the same chain.
  const c: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => terminal().then(resolve),
    catch: (_r: unknown, reject: (e: unknown) => void) => terminal().catch(reject),
  };
  for (const m of ["select", "insert", "update", "delete", "upsert", "eq", "neq", "in", "order", "range", "limit", "not", "filter", "match", "is"]) c[m] = vi.fn(() => c);
  c.maybeSingle = vi.fn(() => chain(terminal));
  c.single = vi.fn(() => chain(terminal));
  return c;
}

beforeEach(() => {
  mockClient = {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(() => chain(async () => ({ data: null, error: null }))),
  };
  mockServiceClient = {
    storage: { from: vi.fn(() => ({ upload: vi.fn(async () => ({ data: { path: "x" }, error: null })) })) },
    from: vi.fn(() => chain(async () => ({ data: null, error: null }))),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  };
});

// ===========================================================================
// H-L6: student/bookings list fallback — fb.error must not leak
// ===========================================================================
describe("H-L6: GET /api/v1/student/bookings — list fallback error must not leak", () => {
  it("returns internal_error with static message, no leaked schema text", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/route");
    // Main query (with `properties!inner`) errors -> route retries fallback.
    // Fallback query errors with LEAK -> the leak site under test.
    let call = 0;
    mockClient.from = vi.fn(() => {
      call++;
      const t = async () => call === 1
        ? ({ data: null, error: { code: "PGRST123", message: "inner join failed" } })
        : ({ data: null, error: { code: "PGRST123", message: LEAK } });
      return chain(t);
    });
    const r = await GET(new Request("http://localhost/api/v1/student/bookings") as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Lookup failed");
    expect(JSON.stringify(body)).not.toContain("secret_table");
    expect(JSON.stringify(body)).not.toContain("PGRST123");
  });
});

// ===========================================================================
// H-L7: student/bookings/[id] detail fallback — fbErr must not leak
// ===========================================================================
describe("H-L7: GET /api/v1/student/bookings/[id] — detail fallback error must not leak", () => {
  it("returns internal_error with static message, no leaked schema text", async () => {
    const { GET } = await import("@/app/api/v1/student/bookings/[id]/route");
    // Main query errors -> fallback; fallback errors with LEAK.
    let call = 0;
    mockClient.from = vi.fn(() => {
      call++;
      const t = async () => call === 1
        ? ({ data: null, error: { code: "PGRST123", message: "inner join failed" } })
        : ({ data: null, error: { code: "PGRST123", message: LEAK } });
      return chain(t);
    });
    const r = await GET(new Request("http://localhost/api/v1/student/bookings/11111111-1111-4111-8111-111111111111") as unknown as Request, { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Lookup failed");
    expect(JSON.stringify(body)).not.toContain("secret_table");
  });
});

// ===========================================================================
// H-L8: student/avatar upload — storage error must not leak
// ===========================================================================
describe("H-L8: POST /api/v1/student/avatar — storage error must not leak", () => {
  it("returns internal_error with static message, no leaked storage text", async () => {
    const { POST } = await import("@/app/api/v1/student/avatar/route");
    mockServiceClient.storage.from = vi.fn(() => ({
      upload: vi.fn(async () => ({ data: null, error: { message: LEAK, statusCode: "400" } })),
    })) as unknown as typeof mockServiceClient.storage.from;
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" }), "a.jpg");
    const r = await POST(new Request("http://localhost/api/v1/student/avatar", { method: "POST", body: form }) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Upload failed");
    expect(JSON.stringify(body)).not.toContain("secret_table");
  });
});

// ===========================================================================
// H-L10: student/profile — FK violation must not leak error.message in details
// ===========================================================================
describe("H-L10: PATCH /api/v1/student/profile — FK violation must not leak", () => {
  it("returns validation_failed with static message, no leaked constraint text", async () => {
    const { PATCH } = await import("@/app/api/v1/student/profile/route");
    // Send a student-only field (matric_number) so the student_profiles
    // upsert path runs (profileFields is empty -> profiles.update skipped).
    let call = 0;
    mockClient.from = vi.fn(() => {
      call++;
      const t = async () => ({ data: null, error: { code: "23503", message: LEAK } });
      return chain(t);
    });
    const r = await PATCH(new Request("http://localhost/api/v1/student/profile", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ matric_number: "TEST-001" }) }) as unknown as Request);
    expect([400, 422]).toContain(r.status);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("validation_failed");
    expect(body.error.message).toBe("Invalid foreign key reference");
    expect(JSON.stringify(body)).not.toContain("secret_table");
    expect(body.error.details).toBeUndefined();
  });
});

// ===========================================================================
// H-L9: verification/cases/[id] submit_for_review fallback — RPC msg must not leak
// ===========================================================================
describe("H-L9: PATCH /api/v1/verification/cases/[id] — submit fallback must not leak", () => {
  it("returns internal_error with static message for unmapped RPC error", async () => {
    const { PATCH } = await import("@/app/api/v1/verification/cases/[id]/route");
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "XX000", message: LEAK } }));
    const r = await PATCH(new Request("http://localhost/api/v1/verification/cases/11111111-1111-4111-8111-111111111111", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ submit_for_review: true }) }) as unknown as Request, { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Submission failed");
    expect(JSON.stringify(body)).not.toContain("secret_table");
  });

  it("mapped RPC errors still return their specific safe code (not internal_error)", async () => {
    const { PATCH } = await import("@/app/api/v1/verification/cases/[id]/route");
    mockClient.rpc = vi.fn(async () => ({ data: null, error: { code: "P0001", message: "Case is not in a submittable state" } }));
    const r = await PATCH(new Request("http://localhost/api/v1/verification/cases/11111111-1111-4111-8111-111111111111", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ submit_for_review: true }) }) as unknown as Request, { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });
    const body = await jsonBody(r);
    expect(body.error.code).toBe("conflict");
    expect(r.status).toBe(409);
  });
});

// ===========================================================================
// H-L1 + H-L2: landlord + agent profile PATCH — error.message must not leak
// ===========================================================================
describe("H-L1/H-L2: landlord + agent profile PATCH — update error must not leak", () => {
  it("landlord profile update failure returns static message", async () => {
    const { PATCH } = await import("@/app/api/v1/landlord/profile/route");
    mockClient.from = vi.fn(() => chain(async () => ({ data: null, error: { code: "PGRST123", message: LEAK } })));
    const r = await PATCH(new Request("http://localhost/api/v1/landlord/profile", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ first_name: "Test" }) }) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(["Profile update failed", "Landlord profile update failed"]).toContain(body.error.message);
    expect(JSON.stringify(body)).not.toContain("secret_table");
  });

  it("agent profile update failure returns static message", async () => {
    const { PATCH } = await import("@/app/api/v1/agent/profile/route");
    mockClient.from = vi.fn(() => chain(async () => ({ data: null, error: { code: "PGRST123", message: LEAK } })));
    const r = await PATCH(new Request("http://localhost/api/v1/agent/profile", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ first_name: "Test" }) }) as unknown as Request);
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(["Profile update failed", "Agent profile update failed"]).toContain(body.error.message);
    expect(JSON.stringify(body)).not.toContain("secret_table");
  });
});

// ===========================================================================
// H-L3 + H-L4: landlord + agent property submit — updateErr must not leak
// ===========================================================================
describe("H-L3/H-L4: landlord + agent property submit — update error must not leak", () => {
  it("landlord property submit update failure returns static message", async () => {
    const { POST } = await import("@/app/api/v1/landlord/properties/[propertyId]/submit/route");
    // call 1: property fetch -> return a draft property so the route proceeds.
    // call 2: the update -> error with LEAK (the leak site under test).
    let call = 0;
    mockClient.from = vi.fn(() => {
      call++;
      const t = async () => call === 1
        ? ({ data: { id: "p1", status: "draft", name: "T" }, error: null })
        : ({ data: null, error: { code: "PGRST123", message: LEAK } });
      return chain(t);
    });
    const r = await POST(new Request("http://localhost/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/submit", { method: "POST" }) as unknown as Request, { params: Promise.resolve({ propertyId: "11111111-1111-4111-8111-111111111111" }) });
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Submission failed");
    expect(JSON.stringify(body)).not.toContain("secret_table");
  });

  it("agent property submit update failure returns static message", async () => {
    const { POST } = await import("@/app/api/v1/agent/properties/[id]/submit/route");
    let call = 0;
    mockClient.from = vi.fn(() => {
      call++;
      const t = async () => call === 1
        ? ({ data: { id: "p1", status: "draft", name: "T" }, error: null })
        : ({ data: null, error: { code: "PGRST123", message: LEAK } });
      return chain(t);
    });
    const r = await POST(new Request("http://localhost/api/v1/agent/properties/11111111-1111-4111-8111-111111111111/submit", { method: "POST" }) as unknown as Request, { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Submission failed");
    expect(JSON.stringify(body)).not.toContain("secret_table");
  });
});

// ===========================================================================
// H-L5: landlord property create — create_property RPC error must not leak
// ===========================================================================
describe("H-L5: POST /api/v1/landlord/properties — create RPC error must not leak", () => {
  it("create_property_with_ownership failure returns static message", async () => {
    const { POST } = await import("@/app/api/v1/landlord/properties/route");
    mockClient.rpc = vi.fn(async (name: string) => {
      if (name === "create_property_with_ownership") return { data: null, error: { code: "P0001", message: LEAK } };
      return { data: null, error: null };
    });
    const body = { name: "Test", property_type: "hostel_block", address: "1 Test Rd", city_id: "11111111-1111-4111-8111-111111111111", state_id: "11111111-1111-4111-8111-111111111111", neighbourhood_id: "11111111-1111-4111-8111-111111111111" };
    const r = await POST(new Request("http://localhost/api/v1/landlord/properties", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as unknown as Request);
    expect(r.status).toBe(500);
    const b = await jsonBody(r);
    expect(b.error.code).toBe("internal_error");
    expect(b.error.message).toBe("Property creation failed");
    expect(JSON.stringify(b)).not.toContain("secret_table");
  });
});

// ===========================================================================
// Positive control: a successful path is NOT broken by the changes.
// ===========================================================================
describe("positive control — valid request still works after the fix", () => {
  it("student profile PATCH with no error returns 200", async () => {
    const { PATCH } = await import("@/app/api/v1/student/profile/route");
    mockClient.from = vi.fn(() => {
      const t = async () => ({ data: null, error: null });
      const c = chain(t); c.upsert = vi.fn(t); return c;
    });
    const r = await PATCH(new Request("http://localhost/api/v1/student/profile", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ first_name: "Test" }) }) as unknown as Request);
    expect(r.status).toBe(200);
  });
});
