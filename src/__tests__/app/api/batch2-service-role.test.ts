/**
 * API-1C Batch 2 — service-role access-control regression tests.
 * ===========================================================================
 * Verifies the Batch 2 changes to the reviewable service-role routes:
 *
 *   1. landlord/.../occupants — the NEEDS_AUTHZ fix: a landlord passing
 *      another landlord's unitId (with their own propertyId) gets 404, not a
 *      cross-tenant leak of booking IDs / occupant PII.
 *   2. landlord/agents/[id]/approve — swapped to the typed client; the RLS
 *      UPDATE policy (tighter than the old JS check) still gates ownership.
 *      Unauthorized (403), cross-tenant (404), and success (200) paths.
 *   3. referrer/profile — the service-role fallback branch is gone; a typed-
 *      client insert success returns the code, and a unique-violation race is
 *      re-read instead of bypassing RLS.
 *   4. student/favourites (GET) — uses the typed client now that
 *      universities.slug is typed; returns the caller's own favourites only.
 *
 * No real database. Supabase, auth, rate-limit, and the typed client are
 * mocked via vi.mock following the API-1B pilot pattern (thenable chain).
 *
 * These tests do NOT exercise the kept REQUIRED_LEGITIMATE routes (those keep
 * serviceClient by design — see API_1C_BATCH_2_IMPLEMENTATION_REPORT.md). The
 * allowlist test (service-role-allowlist.test.ts) guards that boundary.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// --- Mocks (hoisted) --------------------------------------------------------
vi.mock("server-only", () => ({}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
}));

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
    requireAccountActive: vi.fn(),
    requirePropertyManagement: vi.fn(),
    requirePropertyOwnership: vi.fn(),
    requireActiveAssignment: vi.fn(),
    getCurrentUser: vi.fn(),
  };
});

// Typed Supabase client — controllable per test via a stable ref (pilot pattern).
const mockClientRef: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> } = {
  from: vi.fn(),
  rpc: vi.fn(),
};
vi.mock("@/lib/supabase/typed-server", () => ({
  createTypedClient: vi.fn(async () => mockClientRef),
}));

// serviceClient — must NOT be called by the swapped routes. Uses a stable ref
// so the hoisted vi.mock factory can close over it before init runs.
const serviceClientRef: { spy: ReturnType<typeof vi.fn> } = { spy: vi.fn() };
vi.mock("@/lib/api/service-client", () => ({
  serviceClient: (...args: unknown[]) => (serviceClientRef.spy as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

// --- Mock DB chain helper (from the API-1B pilot) ---------------------------
/** Configure mockClientRef.from(table) to resolve list/single/insert queries.
 *  The chain is a THENABLE so `await query` resolves regardless of whether the
 *  route terminates at .single(), .maybeSingle(), .range(), or .order(). */
function setQueryResult(data: unknown, error: unknown = null, count?: number) {
  const result = {
    data,
    error,
    count: count ?? (Array.isArray(data) ? data.length : 0),
  };
  const chain: any = {
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
    single: async () => result,
    maybeSingle: async () => result,
  };
  for (const m of ["select", "insert", "update", "delete", "eq", "neq", "in", "order", "range", "limit", "is", "not"]) {
    chain[m] = vi.fn(() => chain);
  }
  mockClientRef.from = vi.fn(() => chain);
  return chain;
}

/** Configure mockClientRef.rpc(name, args) to resolve with the given result. */
function setRpcResult(data: unknown, error: unknown = null) {
  mockClientRef.rpc = vi.fn(async () => ({ data, error }));
}

/** Build a per-call chain that resolves to `result` (for ordered multi-query routes). */
function chainFor(result: unknown) {
  const chain: any = {
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
    single: async () => result,
    maybeSingle: async () => result,
  };
  for (const m of ["select", "insert", "update", "delete", "eq", "neq", "in", "order", "range", "limit", "is", "not"]) {
    chain[m] = vi.fn(() => chain);
  }
  return chain;
}

// --- Route imports ----------------------------------------------------------
import { GET as occupantsGet } from "@/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/occupants/route";
import { POST as approvePost } from "@/app/api/v1/landlord/agents/[id]/approve/route";
import { GET as referrerGet } from "@/app/api/v1/referrer/profile/route";
import { GET as favouritesGet } from "@/app/api/v1/student/favourites/route";

import { requirePermission, requirePropertyManagement, requireAuth, requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { enforceRateLimit } from "@/lib/api/rate-limit";

const PROFILE_A = "12345678-1234-4234-8234-123456789abc";
const PROFILE_B = "22345678-1234-4234-8234-123456789abc";
const PROPERTY_A = "32345678-1234-4234-8234-123456789abc";
const UNIT_A = "42345678-1234-4234-8234-123456789abc";
const UNIT_B = "52345678-1234-4234-8234-123456789abc";
const ASSIGNMENT_A = "62345678-1234-4234-8234-123456789abc";
const AUTH_USER = { user: { id: PROFILE_A }, profileId: PROFILE_A };

function makeReq(url: string, init?: RequestInit): Request {
  return new Request(`http://localhost${url}`, init);
}

beforeEach(() => {
  vi.resetAllMocks();
  (enforceRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(null);
  (createTypedClient as ReturnType<typeof vi.fn>).mockResolvedValue(mockClientRef);
  (requirePermission as ReturnType<typeof vi.fn>).mockResolvedValue(AUTH_USER);
  (requirePropertyManagement as ReturnType<typeof vi.fn>).mockResolvedValue(AUTH_USER);
  (requireAuth as ReturnType<typeof vi.fn>).mockResolvedValue(AUTH_USER);
  (requireAccountActive as ReturnType<typeof vi.fn>).mockResolvedValue(AUTH_USER);
  setQueryResult(null);
  setRpcResult(null);
});

// ===========================================================================
// 1. landlord/.../occupants — NEEDS_AUTHZ cross-tenant fix
// ===========================================================================
describe("Batch 2: occupants — unitId bound to propertyId (cross-tenant fix)", () => {
  it("serviceClient is NOT called when unitId does not belong to propertyId", async () => {
    setQueryResult(null); // units ownership pre-check → no row → 404
    const res = await occupantsGet(
      makeReq(`/api/v1/landlord/properties/${PROPERTY_A}/units/${UNIT_B}/occupants`),
      { params: Promise.resolve({ propertyId: PROPERTY_A, unitId: UNIT_B }) },
    );
    expect(res.status).toBe(404);
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });

  it("404 (concealment) when unitId belongs to another landlord's property", async () => {
    setQueryResult(null);
    const res = await occupantsGet(
      makeReq(`/api/v1/landlord/properties/${PROPERTY_A}/units/${UNIT_B}/occupants`),
      { params: Promise.resolve({ propertyId: PROPERTY_A, unitId: UNIT_B }) },
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });

  it("403 when requirePropertyManagement denies (landlord does not manage propertyId)", async () => {
    (requirePropertyManagement as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      Object.assign(new Error("Not authorized"), { status: 403, name: "AuthError" }),
    );
    const res = await occupantsGet(
      makeReq(`/api/v1/landlord/properties/${PROPERTY_A}/units/${UNIT_A}/occupants`),
      { params: Promise.resolve({ propertyId: PROPERTY_A, unitId: UNIT_A }) },
    );
    expect(res.status).toBe(403);
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });

  it("200 with occupants when unitId belongs to propertyId and a booking is active", async () => {
    // typed-client from() returns different chains per call, in order:
    // 1. units (maybeSingle) → ownership OK
    // 2. bookings (await .in().order()) → active booking
    // 3. booking_items (await .eq()) → booking_id mapping
    const typedResults = [
      { data: { id: UNIT_A, property_id: PROPERTY_A }, error: null },
      { data: [{ id: "bk1", reference: "BK-1", status: "checked_in", check_in_date: "2026-01-01", check_out_date: "2027-01-01", student_id: PROFILE_B }], error: null },
      { data: [{ booking_id: "bk1" }], error: null },
    ];
    let callIdx = 0;
    mockClientRef.from = vi.fn(() => chainFor(typedResults[callIdx++]));

    // serviceClient Promise.all (profiles, booking_checkins)
    const svcRef = {
      from: vi.fn((table: string) => {
        const r = table === "profiles"
          ? { data: [{ id: PROFILE_B, first_name: "Jane", last_name: "Doe", email: "jane@x.test", phone: "0800" }], error: null }
          : { data: [{ booking_id: "bk1", checked_in_at: "2026-01-02T00:00:00Z" }], error: null };
        return chainFor(r);
      }),
    };
    serviceClientRef.spy.mockReturnValue(svcRef);

    const res = await occupantsGet(
      makeReq(`/api/v1/landlord/properties/${PROPERTY_A}/units/${UNIT_A}/occupants`),
      { params: Promise.resolve({ propertyId: PROPERTY_A, unitId: UNIT_A }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].student_email).toBe("jane@x.test");
    // serviceClient was used ONLY for the legitimate cross-tenant profile/checkin read,
    // AFTER the unitId ownership check passed.
    expect(serviceClientRef.spy).toHaveBeenCalledTimes(1);
  });
});

// ===========================================================================
// 2. landlord/agents/[id]/approve — typed-client swap
// ===========================================================================
describe("Batch 2: agents/[id]/approve — typed client, ownership preserved", () => {
  it("serviceClient is NOT imported/called (swapped to typed client)", async () => {
    setQueryResult(null);
    await approvePost(
      makeReq(`/api/v1/landlord/agents/${ASSIGNMENT_A}/approve`, { method: "POST" }),
      { params: Promise.resolve({ id: ASSIGNMENT_A }) },
    );
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });

  it("404 (concealment) when assignment does not exist (RLS scopes SELECT)", async () => {
    setQueryResult(null);
    const res = await approvePost(
      makeReq(`/api/v1/landlord/agents/${ASSIGNMENT_A}/approve`, { method: "POST" }),
      { params: Promise.resolve({ id: ASSIGNMENT_A }) },
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("403 when permission not held", async () => {
    (requirePermission as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      Object.assign(new Error("Missing permission: landlord.agents.authorize"), { status: 403, name: "AuthError" }),
    );
    const res = await approvePost(
      makeReq(`/api/v1/landlord/agents/${ASSIGNMENT_A}/approve`, { method: "POST" }),
      { params: Promise.resolve({ id: ASSIGNMENT_A }) },
    );
    expect(res.status).toBe(403);
  });

  it("403 (unauthorized) when assignment belongs to another landlord", async () => {
    setQueryResult({ property_id: PROPERTY_A, landlord_user_id: PROFILE_B, status: "pending" });
    const res = await approvePost(
      makeReq(`/api/v1/landlord/agents/${ASSIGNMENT_A}/approve`, { method: "POST" }),
      { params: Promise.resolve({ id: ASSIGNMENT_A }) },
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("unauthorized");
  });

  it("200 (approved) when the caller owns the pending assignment", async () => {
    // 1st from(): SELECT maybeSingle → owned pending assignment.
    // 2nd from(): UPDATE .eq() → success.
    const selectResult = { data: { property_id: PROPERTY_A, landlord_user_id: PROFILE_A, status: "pending" }, error: null };
    const updateResult = { error: null };
    let callIdx = 0;
    mockClientRef.from = vi.fn(() => chainFor(callIdx++ === 0 ? selectResult : updateResult));

    const res = await approvePost(
      makeReq(`/api/v1/landlord/agents/${ASSIGNMENT_A}/approve`, { method: "POST" }),
      { params: Promise.resolve({ id: ASSIGNMENT_A }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({ approved: true });
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// 3. referrer/profile — service-role fallback removed
// ===========================================================================
describe("Batch 2: referrer/profile — typed-client insert, no service-role fallback", () => {
  it("serviceClient is NOT called when the typed-client insert succeeds", async () => {
    const newCode = { id: "code-1", code: "NL-11111111", created_at: "2026-01-01" };
    const results = [
      { data: null, error: null },           // initial select
      { data: newCode, error: null },        // insert single
      { data: [], error: null, count: 0 },   // referrals select
    ];
    let callIdx = 0;
    mockClientRef.from = vi.fn(() => chainFor(results[callIdx++]));
    setRpcResult(null); // get_user_balance

    const res = await referrerGet();
    expect(res.status).toBe(200);
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.data.referralCode).toBe("NL-11111111");
  });

  it("re-reads on a unique-violation race instead of bypassing RLS via serviceClient", async () => {
    const raceRow = { id: "code-1", code: "NL-11111111", created_at: "2026-01-01" };
    const results = [
      { data: null, error: null },                                      // initial select
      { data: null, error: { code: "23505", message: "duplicate" } },   // insert single (race)
      { data: raceRow, error: null },                                   // re-read maybeSingle
      { data: [], error: null, count: 0 },                              // referrals select
    ];
    let callIdx = 0;
    mockClientRef.from = vi.fn(() => chainFor(results[callIdx++]));
    setRpcResult(null);

    const res = await referrerGet();
    expect(res.status).toBe(200);
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.data.referralCode).toBe("NL-11111111");
  });

  it("500 (internal_error) on a non-race insert failure (no silent RLS bypass)", async () => {
    const results = [
      { data: null, error: null },                                            // initial select
      { data: null, error: { code: "42501", message: "permission denied" } }, // insert single
    ];
    let callIdx = 0;
    mockClientRef.from = vi.fn(() => chainFor(results[callIdx++]));
    const res = await referrerGet();
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("internal_error");
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// 4. student/favourites (GET) — typed client, type-drift resolved
// ===========================================================================
describe("Batch 2: student/favourites GET — typed client, universities.slug typed", () => {
  it("serviceClient is NOT called (type-drift workaround removed)", async () => {
    setQueryResult([], null, 0); // favourites range → empty
    const res = await favouritesGet(makeReq("/api/v1/student/favourites"));
    expect(res.status).toBe(200);
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });

  it("returns the caller's own favourites (scoped by user_id = profileId)", async () => {
    const fav = {
      id: "fav-1", property_id: PROPERTY_A, unit_id: null, created_at: "2026-01-01",
      properties: {
        id: PROPERTY_A, name: "Test Hostel", slug: "test-hostel", property_type: "hostel_block",
        status: "published", address: "1 Test St", university_id: "u1", city_id: "c1", state_id: "s1",
        neighbourhood_id: "n1", created_at: "2026-01-01", updated_at: "2026-01-01",
        universities: { id: "u1", name: "Test Uni", short_name: "TU", slug: "test-uni" },
        states: { id: "s1", name: "Lagos" }, cities: { id: "c1", name: "Ikeja" },
        neighbourhoods: { id: "n1", name: "Area" },
        property_images: [], property_facilities: [],
      },
    };
    setQueryResult([fav], null, 1);
    const res = await favouritesGet(makeReq("/api/v1/student/favourites"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].property.slug).toBe("test-hostel");
    expect(body.data[0].property.universities.slug).toBe("test-uni");
    expect(serviceClientRef.spy).not.toHaveBeenCalled();
  });
});
