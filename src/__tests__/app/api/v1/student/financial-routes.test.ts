/**
 * API-3 acceptance remediation — student payment & booking financial routes.
 * ===========================================================================
 * Meaningfully covers the high-risk student financial routes for auth
 * denial, ownership concealment (404 not 403), state-machine conflict, and
 * RPC error-message mapping. No real database, no real Paystack. The typed
 * Supabase client, authorization helpers, and rate limiter are mocked.
 *
 * Routes covered (sibling financial cluster):
 *   - GET  /api/v1/student/payments
 *   - POST /api/v1/student/payments/{id}/retry
 *   - POST /api/v1/student/bookings/{id}/payment
 *   - GET  /api/v1/student/bookings/{id}/receipt
 *   - POST /api/v1/student/bookings/{id}/cancel
 *   - GET  /api/v1/student/refunds
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock("@/lib/api/client-ip", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));

// Authorization helpers — individually controllable per test.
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
    getCurrentUser: vi.fn(),
  };
});

// Typed Supabase client — controllable per test via mockClientRef + rpcResults.
const mockClientRef: { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> } = {
  from: vi.fn(),
  rpc: vi.fn(),
};
vi.mock("@/lib/supabase/typed-server", () => ({
  createTypedClient: vi.fn(async () => mockClientRef),
}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

import { GET as paymentsGET } from "@/app/api/v1/student/payments/route";
import { POST as retryPOST } from "@/app/api/v1/student/payments/[id]/retry/route";
import { POST as paymentPOST } from "@/app/api/v1/student/bookings/[id]/payment/route";
import { GET as receiptGET } from "@/app/api/v1/student/bookings/[id]/receipt/route";
import { POST as cancelPOST } from "@/app/api/v1/student/bookings/[id]/cancel/route";
import { GET as refundsGET } from "@/app/api/v1/student/refunds/route";
import {
  requirePermission,
  requireAccountActive,
  AuthError,
} from "@/lib/auth/authorization";

const AUTH_USER = {
  user: { id: "auth-user-1", email: "u@test.netlodge" },
  profileId: "profile-1",
};

/** Build a thenable query chain that resolves to `result`. */
function chain(result: { data: unknown; error: unknown; count?: number }) {
  const c: any = {
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
    single: async () => result,
    maybeSingle: async () => result,
  };
  for (const m of [
    "select", "insert", "update", "eq", "neq", "order", "range",
    "limit", "is", "delete", "in", "not", "lt", "gte", "lte",
  ]) {
    c[m] = vi.fn(() => c);
  }
  return c;
}

function setFromResult(data: unknown, error: unknown = null, count = 0) {
  const result = { data, error, count };
  mockClientRef.from = vi.fn(() => chain(result)) as any;
}
function setRpcResult(data: unknown, error: unknown = null) {
  mockClientRef.rpc = vi.fn(async () => ({ data, error })) as any;
}

beforeEach(() => {
  vi.resetAllMocks();
  (requirePermission as any).mockResolvedValue(AUTH_USER);
  (requireAccountActive as any).mockResolvedValue(AUTH_USER);
  setFromResult(null);
  setRpcResult(null, null);
});

function req(method: string, path: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("student financial routes — auth denial", () => {
  it("GET /student/payments returns 401 when requirePermission denies", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await paymentsGET(req("GET", "/api/v1/student/payments"));
    expect(res.status).toBe(401);
  });
  it("GET /student/payments returns 403 when permission missing", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await paymentsGET(req("GET", "/api/v1/student/payments"));
    expect(res.status).toBe(403);
  });
  it("POST /student/payments/{id}/retry returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await retryPOST(req("POST", "/api/v1/student/payments/00000000-0000-0000-0000-000000000000/retry"), {
      params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }),
    } as any);
    expect(res.status).toBe(403);
  });
  it("POST /student/bookings/{id}/cancel returns 401 on auth denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await cancelPOST(
      req("POST", "/api/v1/student/bookings/00000000-0000-0000-0000-000000000000/cancel", { reason: "x".repeat(10) }),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) } as any,
    );
    expect(res.status).toBe(401);
  });
});

describe("student financial routes — ownership concealment + validation", () => {
  it("POST /student/payments/{id}/retry rejects a non-UUID id with 400 (invalid_uuid)", async () => {
    const res = await retryPOST(req("POST", "/api/v1/student/payments/not-a-uuid/retry"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    } as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_uuid");
  });
  it("POST /student/payments/{id}/retry returns 404 (not_found) when the payment is not owned by the caller", async () => {
    setFromResult(null); // no payment row visible (RLS concealment)
    const res = await retryPOST(req("POST", "/api/v1/student/payments/00000000-0000-0000-0000-000000000000/retry"), {
      params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }),
    } as any);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("not_found");
  });
  it("POST /student/payments/{id}/retry returns 409 (conflict) when the payment is not in 'failed' state", async () => {
    setFromResult({ id: "p1", status: "success", booking_id: "b1" });
    const res = await retryPOST(req("POST", "/api/v1/student/payments/00000000-0000-0000-0000-000000000000/retry"), {
      params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }),
    } as any);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("conflict");
  });
  it("GET /student/bookings/{id}/receipt rejects non-UUID with 400", async () => {
    const res = await receiptGET(req("GET", "/api/v1/student/bookings/not-a-uuid/receipt"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    } as any);
    expect(res.status).toBe(400);
  });
  it("GET /student/bookings/{id}/receipt returns 404 when booking is not owned/visible", async () => {
    setFromResult(null);
    const res = await receiptGET(req("GET", "/api/v1/student/bookings/00000000-0000-0000-0000-000000000000/receipt"), {
      params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }),
    } as any);
    expect(res.status).toBe(404);
  });
});

describe("student financial routes — RPC error-message mapping (no raw leak)", () => {
  it("POST /student/bookings/{id}/payment maps 'not your booking' RPC error to 404 (concealment, no leak)", async () => {
    setRpcResult(null, { message: "not your booking" });
    const res = await paymentPOST(
      req("POST", "/api/v1/student/bookings/00000000-0000-0000-0000-000000000000/payment"),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) } as any,
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("not_found");
    // The raw RPC message must not appear in the client response.
    expect(JSON.stringify(body)).not.toContain("not your booking");
  });
  it("POST /student/bookings/{id}/payment maps 'hold has expired' to 409 conflict", async () => {
    setRpcResult(null, { message: "hold has expired" });
    const res = await paymentPOST(
      req("POST", "/api/v1/student/bookings/00000000-0000-0000-0000-000000000000/payment"),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) } as any,
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("conflict");
  });
  it("POST /student/bookings/{id}/payment maps an unmapped RPC error to 500 internal_error (no raw leak)", async () => {
    setRpcResult(null, { message: "some unexpected internal DB detail SECRET" });
    const res = await paymentPOST(
      req("POST", "/api/v1/student/bookings/00000000-0000-0000-0000-000000000000/payment"),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) } as any,
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });
  it("POST /student/bookings/{id}/cancel maps 'cannot be cancelled' to 409 conflict", async () => {
    setRpcResult(null, { message: "cannot be cancelled in current status" });
    const res = await cancelPOST(
      req("POST", "/api/v1/student/bookings/00000000-0000-0000-0000-000000000000/cancel", { reason: "changed my mind" }),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) } as any,
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("conflict");
  });
});

describe("student financial routes — success contracts", () => {
  it("GET /student/payments returns 200 with a list + pagination meta", async () => {
    setFromResult(
      [{ id: "p1", status: "success", amount_kobo: 100000 }],
      null,
      1,
    );
    const res = await paymentsGET(req("GET", "/api/v1/student/payments?page=1&perPage=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data).toHaveLength(1);
  });
  it("GET /student/refunds returns 200 with own-row refund enquiries", async () => {
    setFromResult([{ id: "r1", category: "refund_enquiry" }], null, 1);
    const res = await refundsGET();
    expect(res.status).toBe(200);
  });
});
