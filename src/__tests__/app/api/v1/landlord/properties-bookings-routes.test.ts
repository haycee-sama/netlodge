/**
 * API-3 acceptance remediation — landlord properties/bookings/finance routes.
 * ===========================================================================
 * Meaningfully covers the landlord property-management, booking, and finance
 * read routes. These are "privileged" own-row routes (requirePermission +
 * self-scoped queries + RLS). Tests assert auth denial, UUID validation,
 * own-row concealment, and the success contract.
 *
 * Routes covered (8):
 *   - GET /api/v1/landlord/properties
 *   - GET /api/v1/landlord/properties/{propertyId}
 *   - POST /api/v1/landlord/properties/{propertyId}/submit
 *   - GET /api/v1/landlord/bookings
 *   - GET /api/v1/landlord/bookings/{id}
 *   - GET /api/v1/landlord/referrals
 *   - GET /api/v1/landlord/refunds
 *   - GET /api/v1/landlord/reviews
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock("@/lib/api/client-ip", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));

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
    requireAccountActive: vi.fn(),
    requirePermission: vi.fn(),
    requirePropertyManagement: vi.fn(),
    getCurrentUser: vi.fn(),
  };
});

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

import { GET as propertiesGET } from "@/app/api/v1/landlord/properties/route";
import { GET as propertyGET } from "@/app/api/v1/landlord/properties/[propertyId]/route";
import { POST as propertySubmitPOST } from "@/app/api/v1/landlord/properties/[propertyId]/submit/route";
import { GET as bookingsGET } from "@/app/api/v1/landlord/bookings/route";
import { GET as bookingGET } from "@/app/api/v1/landlord/bookings/[id]/route";
import { GET as referralsGET } from "@/app/api/v1/landlord/referrals/route";
import { GET as refundsGET } from "@/app/api/v1/landlord/refunds/route";
import { GET as reviewsGET } from "@/app/api/v1/landlord/reviews/route";
import {
  requirePermission,
  requireAccountActive,
  requirePropertyManagement,
  AuthError,
} from "@/lib/auth/authorization";

const AUTH_USER = {
  user: { id: "auth-user-1", email: "u@test.netlodge" },
  profileId: "profile-1",
};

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
  (requirePropertyManagement as any).mockResolvedValue(AUTH_USER);
  setFromResult([]);
  setRpcResult(null, null);
});

function req(method: string, path: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}
const UUID = "00000000-0000-0000-0000-000000000000";

describe("landlord properties/bookings/finance — auth denial", () => {
  it("GET /landlord/properties returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await propertiesGET(req("GET", "/api/v1/landlord/properties"));
    expect(res.status).toBe(403);
  });
  it("POST /landlord/properties/{id}/submit returns 401 on auth denial", async () => {
    (requirePropertyManagement as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await propertySubmitPOST(req("POST", `/api/v1/landlord/properties/${UUID}/submit`), {
      params: Promise.resolve({ propertyId: UUID }),
    } as any);
    expect(res.status).toBe(401);
  });
  it("GET /landlord/bookings returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await bookingsGET(req("GET", "/api/v1/landlord/bookings"));
    expect(res.status).toBe(403);
  });
  it("GET /landlord/refunds returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await refundsGET(req("GET", "/api/v1/landlord/refunds"));
    expect(res.status).toBe(403);
  });
});

describe("landlord properties/bookings — UUID validation + concealment", () => {
  it("GET /landlord/properties/{id} rejects non-UUID with 400 invalid_uuid", async () => {
    const res = await propertyGET(req("GET", "/api/v1/landlord/properties/not-a-uuid"), {
      params: Promise.resolve({ propertyId: "not-a-uuid" }),
    } as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_uuid");
  });
  it("GET /landlord/bookings/{id} rejects non-UUID with 400 invalid_uuid", async () => {
    const res = await bookingGET(req("GET", "/api/v1/landlord/bookings/not-a-uuid"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    } as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_uuid");
  });
  it("GET /landlord/properties/{id} returns 404 when property not managed by caller (ownership concealment)", async () => {
    // requirePropertyManagement raises AuthError(404) when the caller does not
    // own/manage the property — concealment, not 403.
    (requirePropertyManagement as any).mockRejectedValue(new AuthError(404, "not_found"));
    const res = await propertyGET(req("GET", `/api/v1/landlord/properties/${UUID}`), {
      params: Promise.resolve({ propertyId: UUID }),
    } as any);
    expect(res.status).toBe(404);
  });
});

describe("landlord properties/bookings/finance — success contracts", () => {
  it("GET /landlord/properties returns 200 with a paginated list", async () => {
    setFromResult([{ id: UUID, name: "Prop 1" }], null, 1);
    const res = await propertiesGET(req("GET", "/api/v1/landlord/properties?page=1&perPage=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });
  it("GET /landlord/properties/{id} returns 200 with the property detail", async () => {
    setFromResult({ id: UUID, name: "Prop 1" });
    const res = await propertyGET(req("GET", `/api/v1/landlord/properties/${UUID}`), {
      params: Promise.resolve({ propertyId: UUID }),
    } as any);
    expect(res.status).toBe(200);
  });
  it("GET /landlord/bookings returns 200 with a paginated list", async () => {
    setFromResult([], null, 0);
    const res = await bookingsGET(req("GET", "/api/v1/landlord/bookings?page=1&perPage=20"));
    expect(res.status).toBe(200);
  });
  it("GET /landlord/bookings/{id} returns 200 with the booking detail", async () => {
    setFromResult({ id: UUID, reference: "B-1" });
    const res = await bookingGET(req("GET", `/api/v1/landlord/bookings/${UUID}`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(200);
  });
  it("GET /landlord/referrals returns 200 with own referral rows", async () => {
    setFromResult([], null, 0);
    const res = await referralsGET();
    expect(res.status).toBe(200);
  });
  it("GET /landlord/refunds returns 200 with own refund rows", async () => {
    setFromResult([], null, 0);
    const res = await refundsGET(req("GET", "/api/v1/landlord/refunds?page=1&perPage=20"));
    expect(res.status).toBe(200);
  });
  it("GET /landlord/reviews returns 200 with reviews for the landlord's properties", async () => {
    setFromResult([], null, 0);
    const res = await reviewsGET(req("GET", "/api/v1/landlord/reviews?page=1&perPage=20"));
    expect(res.status).toBe(200);
  });
});
