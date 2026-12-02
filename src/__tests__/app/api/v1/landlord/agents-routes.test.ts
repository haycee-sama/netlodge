/**
 * API-3 acceptance remediation — landlord agent assignment routes.
 * ===========================================================================
 * Meaningfully covers the landlord agent-assignment cluster, which the
 * consolidated acceptance audit flagged as a deferred-defect cluster
 * (approve/revoke use a direct RLS `.update(...)` that can silently affect
 * 0 rows — the same class of bug migration 0116 fixed for the agent-side
 * accept/reject). These tests cover the auth gate, ownership concealment,
 * and state-machine conflicts that CAN be safely asserted with mocks.
 *
 * Routes covered:
 *   - GET  /api/v1/landlord/agents
 *   - POST /api/v1/landlord/agents/{id}/approve
 *   - POST /api/v1/landlord/agents/{id}/revoke
 *   - GET  /api/v1/landlord/agents/search
 *
 * The deferred silent-success / missing-audit defect on approve+revoke is
 * documented in the route coverage report; it is NOT fixed here (DB change
 * required, out of API-3 scope).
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
    requirePermission: vi.fn(),
    requireAccountActive: vi.fn(),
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

import { GET as agentsGET, POST as agentsPOST } from "@/app/api/v1/landlord/agents/route";
import { POST as approvePOST } from "@/app/api/v1/landlord/agents/[id]/approve/route";
import { POST as revokePOST } from "@/app/api/v1/landlord/agents/[id]/revoke/route";
import { GET as searchGET } from "@/app/api/v1/landlord/agents/search/route";
import { requirePermission, AuthError } from "@/lib/auth/authorization";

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
    "limit", "is", "delete", "in", "not", "lt", "gte", "lte", "ilike",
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
const UUID = "00000000-0000-0000-0000-000000000000";

describe("landlord agents — auth denial", () => {
  it("GET /landlord/agents returns 401 on auth denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await agentsGET();
    expect(res.status).toBe(401);
  });
  it("GET /landlord/agents returns 403 on missing permission", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await agentsGET();
    expect(res.status).toBe(403);
  });
  it("POST /landlord/agents/{id}/approve returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await approvePOST(req("POST", `/api/v1/landlord/agents/${UUID}/approve`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(403);
  });
  it("POST /landlord/agents/{id}/revoke returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await revokePOST(req("POST", `/api/v1/landlord/agents/${UUID}/revoke`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(403);
  });
});

describe("landlord agents — validation + ownership concealment", () => {
  it("POST /landlord/agents/{id}/approve rejects non-UUID with 400 invalid_uuid", async () => {
    const res = await approvePOST(req("POST", "/api/v1/landlord/agents/not-a-uuid/approve"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    } as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_uuid");
  });
  it("POST /landlord/agents/{id}/approve returns 404 when assignment not visible (concealment)", async () => {
    setFromResult(null); // assignment not found / not visible
    const res = await approvePOST(req("POST", `/api/v1/landlord/agents/${UUID}/approve`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("not_found");
  });
  it("POST /landlord/agents/{id}/approve returns 403 unauthorized when assignment belongs to another landlord", async () => {
    setFromResult({ id: UUID, landlord_user_id: "other-landlord", status: "pending" });
    const res = await approvePOST(req("POST", `/api/v1/landlord/agents/${UUID}/approve`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("unauthorized");
  });
  it("POST /landlord/agents/{id}/approve returns 409 conflict when assignment is not pending", async () => {
    setFromResult({ id: UUID, landlord_user_id: AUTH_USER.profileId, status: "approved" });
    const res = await approvePOST(req("POST", `/api/v1/landlord/agents/${UUID}/approve`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("conflict");
  });
  it("POST /landlord/agents/{id}/revoke returns 409 conflict when already revoked", async () => {
    setFromResult({ id: UUID, landlord_user_id: AUTH_USER.profileId, status: "revoked" });
    const res = await revokePOST(req("POST", `/api/v1/landlord/agents/${UUID}/revoke`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("conflict");
  });
});

describe("landlord agents — success + search contracts", () => {
  it("GET /landlord/agents returns 200 with empty list when landlord owns no properties", async () => {
    setFromResult([], null, 0); // no ownerships
    const res = await agentsGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
  });
  it("GET /landlord/agents/search returns 400 invalid_request when query < 3 chars", async () => {
    const res = await searchGET(req("GET", "/api/v1/landlord/agents/search?q=ab"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_request");
  });
  it("POST /landlord/agents invite returns 404 not_found when landlord does not own the property", async () => {
    setRpcResult(false, null); // owns_property RPC returns false
    const res = await agentsPOST(
      req("POST", "/api/v1/landlord/agents", {
        property_id: UUID,
        agent_user_id: UUID,
      }),
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("not_found");
  });
});
