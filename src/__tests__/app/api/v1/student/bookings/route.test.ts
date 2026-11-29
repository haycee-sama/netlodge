/**
 * Unit tests: GAP-F3 Part 1 — booking route RPC error diagnostics.
 * ===========================================================================
 * File under test: src/app/api/v1/student/bookings/route.ts (POST handler).
 *
 * Scope (per Chief Engineer authorisation, GAP-F3 Part 1 ONLY):
 *   1. When the `create_booking` RPC fails with an UNMAPPED error, the route
 *      logs the raw structured RPC error (code, message, details, hint, payload)
 *      server-side with a correlationId.
 *   2. The correlationId in the log EQUALS the correlationId returned to the
 *      client, so an operator can correlate a client report with the log entry.
 *   3. The client receives ONLY a safe, stable error response — no raw DB
 *      message, no SQL, no hint, no stack trace. Only the opaque SQLSTATE code
 *      is surfaced in `details.rpc_error_code`.
 *   4. A mapped RPC error (e.g. 23505 duplicate) still returns its specific
 *      structured code — the new diagnostic path is the FALLBACK only.
 *   5. A successful booking still returns 200 with the booking payload —
 *      the success path is unchanged.
 *
 * No real database. Supabase client, auth, and rate-limit are mocked.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// --- Mocks (hoisted by Vitest before imports) -----------------------------
// `server-only` throws outside a server context; mock it to a no-op.
vi.mock("server-only", () => ({}));

// Rate limiter: never rate-limited in unit tests.
vi.mock("@/lib/api/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
}));

// Authorization: requirePermission returns a fixed profileId so the route
// proceeds to the RPC call without real auth.
vi.mock("@/lib/auth/authorization", () => ({
  requirePermission: vi.fn(async () => ({
    user: { id: "auth-user-1", email: "student@test.netlodge" },
    profileId: "profile-student-1",
  })),
}));

// The typed Supabase server client. We control its rpc() and from() chain.
// Declared with `let` at module scope so the hoisted factory can close over it.
let mockClient: {
  rpc: ReturnType<typeof vi.fn>;
  from: ReturnType<typeof vi.fn>;
};
vi.mock("@/lib/supabase/typed-server", () => ({
  createTypedClient: vi.fn(async () => mockClient),
}));

// `next/headers` is imported transitively by the real typed-server, but since
// we mock typed-server entirely, cookies() is never called. Mock to be safe.
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

// --- Import the route AFTER mocks are in place -----------------------------
import { POST } from "@/app/api/v1/student/bookings/route";

// --- Helpers ---------------------------------------------------------------
const VALID_BODY = {
  // Valid v4 UUIDs (uuidSchema rejects nil/zero-version UUIDs).
  unit_id: "11111111-1111-4111-8111-111111111111",
  property_id: "22222222-2222-4222-8222-222222222222",
  check_in: "2027-01-01",
  check_out: "2027-04-01",
  rental_period: "quarterly",
};

function makeRequest(body: unknown): Request {
  return new Request("http://localhost/api/v1/student/bookings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Configure mockClient.rpc to return specific values per RPC name. */
function setRpcReturns(map: Record<string, { data: unknown; error: unknown }>) {
  mockClient.rpc = vi.fn(async (name: string) => map[name] ?? { data: null, error: null });
}

/** Configure mockClient.from() to resolve the booking fetch to `booking`. */
function setBookingFetch(booking: unknown) {
  const terminal = async () => ({ data: booking, error: null });
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "order", "range", "limit", "not", "filter", "match"]) {
    chain[m] = vi.fn(() => chain);
  }
  chain.maybeSingle = vi.fn(terminal);
  chain.single = vi.fn(terminal);
  mockClient.from = vi.fn(() => chain);
}

beforeEach(() => {
  // Default mock client: config RPC returns 45, create_booking returns success,
  // booking fetch returns a minimal booking object.
  mockClient = {
    rpc: vi.fn(async (name: string) => {
      if (name === "get_active_config_value") return { data: 45, error: null };
      if (name === "create_booking") return { data: "booking-uuid-1", error: null };
      return { data: null, error: null };
    }),
    from: vi.fn(() => {
      const terminal = async () => ({
        data: {
          id: "booking-uuid-1",
          reference: "NL-TEST-1",
          status: "pending_payment",
          check_in_date: "2027-01-01",
          check_out_date: "2027-04-01",
          hold_expires_at: "2027-01-01T01:00:00Z",
          properties: { id: "p2", name: "Test Property", slug: "test-property" },
          booking_items: [{ unit_id: "u1", unit_name_snapshot: "Unit 1" }],
          booking_cost_breakdowns: [{ total_kobo: 100000, currency: "NGN" }],
        },
        error: null,
      });
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "range", "limit"]) c[m] = vi.fn(() => c);
      c.maybeSingle = vi.fn(terminal);
      return c;
    }),
  };
});

describe("GAP-F3 Part 1 — POST /api/v1/student/bookings RPC error diagnostics", () => {
  describe("unmapped RPC error → diagnostic log + safe client response", () => {
    it("logs the raw structured RPC error server-side with a correlationId", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      setRpcReturns({
        get_active_config_value: { data: 45, error: null },
        create_booking: {
          data: null,
          error: {
            code: "42703",
            message: 'column "x" of relation "booking_cost_breakdowns" does not exist',
            details: undefined_column_internal_detail,
            hint: undefined_column_internal_hint,
          },
        },
      });

      await POST(makeRequest(VALID_BODY));

      expect(spy).toHaveBeenCalledTimes(1);
      const [label, payload] = spy.mock.calls[0];
      expect(label).toBe("[bookings.create] RPC failed");
      expect(payload).toMatchObject({
        correlationId: expect.any(String),
        rpc_error_code: "42703",
        rpc_error_message: 'column "x" of relation "booking_cost_breakdowns" does not exist',
        rpc_error_details: undefined_column_internal_detail,
        rpc_error_hint: undefined_column_internal_hint,
        payload: {
          unit_id: VALID_BODY.unit_id,
          property_id: VALID_BODY.property_id,
          check_in: "2027-01-01",
          check_out: "2027-04-01",
          rental_period: "quarterly",
          hold_minutes: 45,
        },
      });
      // correlationId is a UUID v4
      expect(payload.correlationId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      spy.mockRestore();
    });

    it("returns the SAME correlationId to the client as in the log (linkage)", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      setRpcReturns({
        get_active_config_value: { data: 45, error: null },
        create_booking: {
          data: null,
          error: { code: "23503", message: "fk violation internal detail", details: null, hint: null },
        },
      });

      const res = await POST(makeRequest(VALID_BODY));
      const body = await res.json();

      const loggedCid = spy.mock.calls[0][1].correlationId;
      expect(body.error.correlationId).toBe(loggedCid);
      spy.mockRestore();
    });

    it("client response is 500 + internal_error with generic message (no leak)", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      setRpcReturns({
        get_active_config_value: { data: 45, error: null },
        create_booking: {
          data: null,
          error: {
            code: "42P01",
            message: "internal: relation does_not_exist does not exist",
            details: "internal detail leakage",
            hint: "internal hint leakage",
          },
        },
      });

      const res = await POST(makeRequest(VALID_BODY));
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body.error.code).toBe("internal_error");
      // Generic message — NOT the raw DB message
      expect(body.error.message).toBe("Booking creation failed");
      expect(body.error.message).not.toContain("does_not_exist");
      // Only the opaque SQLSTATE code is surfaced
      expect(body.error.details).toEqual({ rpc_error_code: "42P01" });
      // No raw message/details/hint leak into the client body
      const bodyStr = JSON.stringify(body);
      expect(bodyStr).not.toContain("internal: relation");
      expect(bodyStr).not.toContain("internal detail leakage");
      expect(bodyStr).not.toContain("internal hint leakage");
    });

    it("surfaces rpc_error_code 'unknown' when the RPC error has no code", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      setRpcReturns({
        get_active_config_value: { data: 45, error: null },
        create_booking: { data: null, error: { code: undefined, message: "something" } },
      });

      const res = await POST(makeRequest(VALID_BODY));
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body.error.details).toEqual({ rpc_error_code: "unknown" });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][1].rpc_error_code).toBe("unknown");
      spy.mockRestore();
    });
  });

  describe("mapped RPC errors still return their specific code (fallback is last-resort)", () => {
    it("23505 duplicate → 409 conflict (not the diagnostic fallback)", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      setRpcReturns({
        get_active_config_value: { data: 45, error: null },
        create_booking: {
          data: null,
          error: { code: "23505", message: "duplicate key value" },
        },
      });

      const res = await POST(makeRequest(VALID_BODY));
      const body = await res.json();

      expect(res.status).toBe(409);
      expect(body.error.code).toBe("conflict");
      expect(body.error.message).toBe("Duplicate booking");
      // The diagnostic log MUST NOT fire for mapped errors
      expect(console.error).not.toHaveBeenCalled();
    });

    it("'unit not available' → 409 conflict (not the diagnostic fallback)", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      setRpcReturns({
        get_active_config_value: { data: 45, error: null },
        create_booking: {
          data: null,
          error: { code: "P0001", message: "Unit is not available for the requested dates" },
        },
      });

      const res = await POST(makeRequest(VALID_BODY));
      const body = await res.json();

      expect(res.status).toBe(409);
      expect(body.error.code).toBe("conflict");
      expect(console.error).not.toHaveBeenCalled();
    });
  });

  describe("successful booking — unchanged behaviour", () => {
    it("returns 200 with the booking payload when create_booking succeeds", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      // default mockClient already returns success; ensure fetch returns a booking
      setBookingFetch({
        id: "booking-uuid-1",
        reference: "NL-TEST-1",
        status: "pending_payment",
        check_in_date: "2027-01-01",
        check_out_date: "2027-04-01",
        hold_expires_at: "2027-01-01T01:00:00Z",
        properties: { id: "p2", name: "Test Property", slug: "test-property" },
        booking_items: [{ unit_id: "u1", unit_name_snapshot: "Unit 1" }],
        booking_cost_breakdowns: [{ total_kobo: 100000, currency: "NGN" }],
      });

      const res = await POST(makeRequest(VALID_BODY));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data).toMatchObject({
        booking_id: "booking-uuid-1",
        reference: "NL-TEST-1",
        status: "pending_payment",
        property: { id: "p2", name: "Test Property", slug: "test-property" },
        unit: { unit_id: "u1", unit_name_snapshot: "Unit 1" },
        cost: { total_kobo: 100000, currency: "NGN" },
      });
      // No diagnostic log on success
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  describe("input validation — unchanged", () => {
    it("invalid JSON body → 400 invalid_request (before any RPC)", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await POST(
        new Request("http://localhost/api/v1/student/bookings", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "not json",
        }),
      );
      const body = await res.json();
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("invalid_request");
      expect(mockClient.rpc).not.toHaveBeenCalled();
    });

    it("missing required field → 400 validation_failed", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await POST(makeRequest({ unit_id: "not-a-uuid" }));
      const body = await res.json();
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("validation_failed");
      expect(mockClient.rpc).not.toHaveBeenCalled();
    });
  });
});

describe("GAP-F3 — KYC rejection mapping (P0001 + 'Student verification required')", () => {
  const KYC_MESSAGE =
    "Student verification required before booking. Please complete your KYC verification.";

  it("maps the known KYC rejection to 403 verification_required (no leak, no correlationId)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    setRpcReturns({
      get_active_config_value: { data: 45, error: null },
      create_booking: {
        data: null,
        // Realistic Postgres error: SQLSTATE P0001 (RAISE) from the trigger.
        error: {
          code: "P0001",
          message: KYC_MESSAGE,
          details: "internal trigger detail that must not leak",
          hint: "internal trigger hint that must not leak",
        },
      },
    });

    const res = await POST(makeRequest(VALID_BODY));
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.error.code).toBe("verification_required");
    expect(body.error.message).toBe(KYC_MESSAGE);
    // Mapped errors take the mapped branch: no diagnostic log and no
    // rpc_error_code surfaced in `details` — consistent with the existing
    // 23505 mapping. (fail() always assigns a random correlationId; that is
    // unrelated to the diagnostic log linkage.)
    expect(spy).not.toHaveBeenCalled();
    expect(body.error.details).toBeUndefined();
    // No raw SQL / DB internals leak into the client body.
    const bodyStr = JSON.stringify(body);
    expect(bodyStr).not.toContain("internal trigger detail");
    expect(bodyStr).not.toContain("internal trigger hint");
    expect(bodyStr).not.toContain("P0001");
    spy.mockRestore();
  });

  it("does NOT map an unrelated P0001 (e.g. 'Unit is not available') to verification_required", async () => {
    // Regression guard: the KYC branch matches P0001 + the KYC message together,
    // so a different P0001 RAISE must fall through to its existing mapping (409),
    // not be swept into 403 verification_required.
    vi.spyOn(console, "error").mockImplementation(() => {});
    setRpcReturns({
      get_active_config_value: { data: 45, error: null },
      create_booking: {
        data: null,
        error: { code: "P0001", message: "Unit is not available for the requested dates" },
      },
    });

    const res = await POST(makeRequest(VALID_BODY));
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("conflict");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("an unrelated RPC error still follows the generic 500 diagnostic path", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    setRpcReturns({
      get_active_config_value: { data: 45, error: null },
      create_booking: {
        data: null,
        error: {
          code: "23503",
          message: "insert or update on table violates foreign key constraint bookings_x_fkey",
          details: "internal fk detail",
          hint: "internal fk hint",
        },
      },
    });

    const res = await POST(makeRequest(VALID_BODY));
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Booking creation failed");
    expect(body.error.details).toEqual({ rpc_error_code: "23503" });
    expect(body.error.correlationId).toEqual(expect.any(String));
    // Diagnostic log fired once, with the same correlationId returned to client.
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1].correlationId).toBe(body.error.correlationId);
    expect(spy.mock.calls[0][1].rpc_error_code).toBe("23503");
    // No raw DB internals leak to the client.
    const bodyStr = JSON.stringify(body);
    expect(bodyStr).not.toContain("foreign key constraint");
    expect(bodyStr).not.toContain("internal fk detail");
    expect(bodyStr).not.toContain("internal fk hint");
    spy.mockRestore();
  });

  it("existing 23505 handling remains 409 conflict (unchanged)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setRpcReturns({
      get_active_config_value: { data: 45, error: null },
      create_booking: {
        data: null,
        error: { code: "23505", message: "duplicate key value violates unique constraint" },
      },
    });

    const res = await POST(makeRequest(VALID_BODY));
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error.code).toBe("conflict");
    expect(body.error.message).toBe("Duplicate booking");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("correlation-ID behaviour is consistent with the existing response contract", async () => {
    // Contract: MAPPED errors (incl. the new verification_required branch) do
    // NOT allocate a correlationId and do NOT log — they return before the
    // diagnostic block, exactly like the existing 23505 mapping. Only UNMAPPED
    // errors allocate + log a correlationId and surface rpc_error_code.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    // Mapped KYC → no diagnostic log, no rpc_error_code in details.
    setRpcReturns({
      get_active_config_value: { data: 45, error: null },
      create_booking: { data: null, error: { code: "P0001", message: KYC_MESSAGE } },
    });
    const mappedRes = await POST(makeRequest(VALID_BODY));
    const mappedBody = await mappedRes.json();
    expect(mappedBody.error.details).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();

    // Unmapped → correlationId present + log, and the client correlationId
    // equals the logged one (linkage preserved).
    setRpcReturns({
      get_active_config_value: { data: 45, error: null },
      create_booking: {
        data: null,
        error: { code: "XX000", message: "some unmapped internal error" },
      },
    });
    const unmappedRes = await POST(makeRequest(VALID_BODY));
    const unmappedBody = await unmappedRes.json();
    expect(unmappedBody.error.correlationId).toEqual(expect.any(String));
    expect(unmappedBody.error.details).toEqual({ rpc_error_code: "XX000" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1].correlationId).toBe(unmappedBody.error.correlationId);
    spy.mockRestore();
  });
});

// Internal-detail constants (would be DB-leaking if surfaced — used to prove
// they are NOT leaked to the client).
const undefined_column_internal_detail =
  'Column "x" referenced in foreign key constraint "booking_cost_breakdowns_x_fkey"';
const undefined_column_internal_hint =
  "There is a column named x in table bookings, but it cannot be referenced from here.";
