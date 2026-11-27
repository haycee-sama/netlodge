/**
 * API-1B B4 — apiHandler pilot regression tests.
 * ===========================================================================
 * Verifies the 3 converted pilot routes preserve their pre-pilot contracts:
 *   1. GET /api/v1/me                              (auth:"required", no perm)
 *   2. GET /api/v1/landlord/properties             (auth:"required" + permission + ratelimit read)
 *   3. POST /api/v1/landlord/properties/[id]/units (auth:"required" + ownership + ratelimit mutation + body)
 *
 * Per-route matrix (directive B4):
 *   - unauthenticated request → 401
 *   - authenticated but unauthorized → 403
 *   - authorized request → success (200/201)
 *   - invalid request body/query → 400
 *   - missing or inaccessible resource → 404 (concealment)
 *   - expected success + failure response shapes
 *   - correlation ID behaviour (present in error responses)
 *
 * No real database. Supabase, auth, rate-limit mocked via vi.mock.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// --- Mocks (hoisted) --------------------------------------------------------
vi.mock("server-only", () => ({}));

// Rate limiter: never rate-limited in unit tests.
vi.mock("@/lib/api/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
}));

// Authorization helpers — individually controllable per test via mockResolvedValueOnce.
// requireAuth / requirePermission / getCurrentUser throw AuthError(401/403/404) to
// simulate denial; the apiHandler's withErrorHandling layer maps those to responses.
vi.mock("@/lib/auth/authorization", () => {
  class AuthError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = "AuthError";
    }
  }
  return {
    AuthError,
    requireAuth: vi.fn(),
    requirePermission: vi.fn(),
    getCurrentUser: vi.fn(),
    requireAccountActive: vi.fn(),
    requirePropertyManagement: vi.fn(),
  };
});

// Typed Supabase client — controllable per test. Use a stable ref object so the
// hoisted vi.mock factory can close over it before `let` initialization runs.
const mockClientRef: { from: ReturnType<typeof vi.fn> } = { from: vi.fn() };
vi.mock("@/lib/supabase/typed-server", () => ({
  createTypedClient: vi.fn(async () => mockClientRef),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

// --- Imports after mocks ----------------------------------------------------
import { GET as meGet } from "@/app/api/v1/me/route";
import { GET as landlordPropertiesGet } from "@/app/api/v1/landlord/properties/route";
import { POST as unitsPost, GET as unitsGet } from "@/app/api/v1/landlord/properties/[propertyId]/units/route";
import {
  requireAuth,
  requirePermission,
  requirePropertyManagement,
  AuthError,
} from "@/lib/auth/authorization";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { createTypedClient } from "@/lib/supabase/typed-server";

// --- Mock DB chain helper ---------------------------------------------------
/** Configure mockClientRef.from(table) to resolve list/single/insert queries.
 *  The chain is a THENABLE so `await query` resolves regardless of whether the
 *  route terminates at .single(), .maybeSingle(), .range(), or .order(). */
function setQueryResult(data: unknown, error: unknown = null) {
  const result = { data, error, count: Array.isArray(data) ? data.length : 0 };
  // Build a thenable chain: each method returns the chain, and `await chain`
  // resolves to `result`. .single/.maybeSingle also resolve to `result`.
  const chain: any = {
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
    single: async () => result,
    maybeSingle: async () => result,
  };
  for (const m of ["select", "insert", "update", "eq", "neq", "order", "range", "limit", "is", "delete"]) {
    chain[m] = vi.fn(() => chain);
  }
  // .select always returns the chainable thenable (real supabase returns a
  // builder; the count option just adds `count` to the eventual result, which
  // our thenable already includes).
  chain.select = vi.fn(() => chain);
  mockClientRef.from = vi.fn(() => chain);
}

beforeEach(() => {
  // resetAllMocks clears call history AND implementation/Once-queues, so no
  // mockRejectedValueOnce from a previous test can bleed across. We then
  // re-establish every mock's default implementation; tests override what they need.
  vi.resetAllMocks();
  (enforceRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(null);
  (createTypedClient as ReturnType<typeof vi.fn>).mockResolvedValue(mockClientRef);
  (requireAuth as ReturnType<typeof vi.fn>).mockResolvedValue(AUTH_USER);
  (requirePermission as ReturnType<typeof vi.fn>).mockResolvedValue(AUTH_USER);
  (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValue(AUTH_USER);
  setQueryResult(null);
});

const AUTH_USER = { user: { id: "auth-user-1", email: "u@test.netlodge" }, profileId: "profile-1" };

function makeReq(method: string, path: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

// ===========================================================================
// PILOT 1 — GET /api/v1/me
// ===========================================================================
describe("Pilot 1: GET /api/v1/me (apiHandler, auth:required, no permission)", () => {
  it("401 unauthenticated when requireAuth throws AuthError(401)", async () => {
    (requireAuth as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new AuthError(401, "Authentication required"));
    const res = await meGet(makeReq("GET", "/api/v1/me"));
    const body = await res.json();
    expect(res.status).toBe(401);
    expect(body.error.code).toBe("unauthenticated");
    expect(body.error.message).toBe("Authentication required");
    expect(body.error.correlationId).toMatch(/^[\da-f-]{36}$/i);
  });

  it("200 success: returns { id, profile } when authenticated", async () => {
    (requireAuth as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    const profile = { id: "profile-1", email: "u@test.netlodge", first_name: "U" };
    setQueryResult(profile);
    const res = await meGet(makeReq("GET", "/api/v1/me"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toEqual({ id: "auth-user-1", profile });
  });
});

// ===========================================================================
// PILOT 2 — GET /api/v1/landlord/properties
// ===========================================================================
describe("Pilot 2: GET /api/v1/landlord/properties (apiHandler, auth+permission+ratelimit read)", () => {
  it("401 unauthenticated", async () => {
    (requirePermission as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new AuthError(401, "Authentication required"));
    const res = await landlordPropertiesGet(makeReq("GET", "/api/v1/landlord/properties"));
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthenticated");
  });

  it("403 unauthorized when permission not held", async () => {
    (requirePermission as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new AuthError(403, "Missing permission: landlord.properties.read_own"));
    const res = await landlordPropertiesGet(makeReq("GET", "/api/v1/landlord/properties"));
    const body = await res.json();
    expect(res.status).toBe(403);
    expect(body.error.code).toBe("unauthorized");
    expect(body.error.correlationId).toMatch(/^[\da-f-]{36}$/i);
  });

  it("200 success with pagination when authorized", async () => {
    (requirePermission as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    const rows = [
      { property_id: "p1", ownership_share: 100, is_primary_owner: true, assigned_at: "2026-01-01", properties: { id: "p1", name: "Prop 1" } },
    ];
    setQueryResult(rows);
    const res = await landlordPropertiesGet(makeReq("GET", "/api/v1/landlord/properties?page=1&per_page=20"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ property_id: "p1", property: { id: "p1", name: "Prop 1" } });
    expect(body.meta.pagination).toEqual({ page: 1, perPage: 20, total: 1 });
  });
});

// ===========================================================================
// PILOT 3 — POST /api/v1/landlord/properties/[propertyId]/units
// ===========================================================================
describe("Pilot 3: POST .../units (apiHandler, ownership + ratelimit mutation + body schema)", () => {
  const VALID_BODY = {
    name: "Room 101",
    unit_type: "single_room",
    capacity: 1,
    rent_kobo: 500000,
  };
  const routeCtx = { params: Promise.resolve({ propertyId: "11111111-1111-4111-8111-111111111111" }) };

  it("401 unauthenticated", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new AuthError(401, "Authentication required"));
    const res = await unitsPost(makeReq("POST", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units", VALID_BODY), routeCtx);
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthenticated");
  });

  it("404 concealment when caller does not own/manage the property", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new AuthError(404, "Resource not available"));
    const res = await unitsPost(makeReq("POST", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units", VALID_BODY), routeCtx);
    const body = await res.json();
    expect(res.status).toBe(404);
    // 404 is intentionally generic to avoid leaking existence
    expect(body.error.code).toBe("not_found");
    expect(body.error.message).toBe("Resource not available");
  });

  it("400 invalid_request when body is not valid JSON", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    const res = await unitsPost(
      new Request("http://localhost/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "not json",
      }),
      routeCtx,
    );
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("invalid_request");
  });

  it("400 validation_failed when body fails schema (negative rent)", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    const res = await unitsPost(
      makeReq("POST", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units", { ...VALID_BODY, rent_kobo: -100 }),
      routeCtx,
    );
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("validation_failed");
    expect(body.error.details).toBeInstanceOf(Array);
    expect(body.error.correlationId).toMatch(/^[\da-f-]{36}$/i);
  });

  it("400 validation_failed when unit_type is not in the enum", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    const res = await unitsPost(
      makeReq("POST", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units", { ...VALID_BODY, unit_type: "mansion" }),
      routeCtx,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("validation_failed");
  });

  it("201 created: returns the created unit when authorized + valid", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    const created = { id: "unit-1", name: "Room 101", unit_type: "single_room", status: "available", capacity: 1, rent_kobo: 500000, created_at: "2026-01-01" };
    setQueryResult(created);
    const res = await unitsPost(makeReq("POST", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units", VALID_BODY), routeCtx);
    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.data).toEqual(created);
  });

  it("500 internal_error (generic, no leak) when the insert fails", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    setQueryResult(null, { code: "23503", message: "fk violation internal detail" });
    const res = await unitsPost(makeReq("POST", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units", VALID_BODY), routeCtx);
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Unit creation failed");
    // No internal DB detail leaked
    expect(JSON.stringify(body)).not.toContain("fk violation");
  });
});

// ===========================================================================
// PILOT 3 (GET) — list units (ownership read)
// ===========================================================================
describe("Pilot 3 (GET): GET .../units (ownership read)", () => {
  const routeCtx = { params: Promise.resolve({ propertyId: "11111111-1111-4111-8111-111111111111" }) };

  it("404 concealment when caller does not manage the property", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new AuthError(404, "Resource not available"));
    const res = await unitsGet(makeReq("GET", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units"), routeCtx);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("200 success: returns unit list when authorized", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValueOnce(AUTH_USER);
    const units = [{ id: "u1", name: "Room 1", unit_type: "single_room" }];
    setQueryResult(units);
    const res = await unitsGet(makeReq("GET", "/api/v1/landlord/properties/11111111-1111-4111-8111-111111111111/units"), routeCtx);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toEqual(units);
  });
});
