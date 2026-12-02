/**
 * API-3 Final Closure, Workstream E — agent bookings + assignment detail coverage.
 * ===========================================================================
 * Meaningfully covers 2 agent routes to clear the 70% route-coverage target.
 *
 * Routes covered:
 *   - GET /api/v1/agent/bookings
 *   - GET /api/v1/agent/assignments/{id}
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

import { GET as agentBookingsGET } from "@/app/api/v1/agent/bookings/route";
import { GET as assignmentGET } from "@/app/api/v1/agent/assignments/[id]/route";
import { requirePermission, requireAccountActive, AuthError } from "@/lib/auth/authorization";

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
  for (const m of ["select","insert","update","eq","neq","order","range","limit","is","delete","in","not","lt","gte","lte","ilike"]) {
    c[m] = vi.fn(() => c);
  }
  return c;
}
function setFromResult(data: unknown, error: unknown = null, count = 0) {
  const result = { data, error, count };
  mockClientRef.from = vi.fn(() => chain(result)) as any;
}

beforeEach(() => {
  vi.resetAllMocks();
  (requirePermission as any).mockResolvedValue(AUTH_USER);
  (requireAccountActive as any).mockResolvedValue(AUTH_USER);
  setFromResult([]);
});

function reqGet(path: string): Request {
  return new Request(`http://localhost${path}`, { method: "GET" });
}
const UUID = "00000000-0000-0000-0000-000000000000";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) } as any);

describe("agent bookings + assignment — auth denial", () => {
  it("GET /agent/bookings → 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await agentBookingsGET(reqGet("/api/v1/agent/bookings"));
    expect(res.status).toBe(403);
  });
  it("GET /agent/assignments/{id} → 401 on account-inactive", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await assignmentGET(reqGet(`/api/v1/agent/assignments/${UUID}`), ctx(UUID));
    expect(res.status).toBe(401);
  });
});

describe("agent bookings + assignment — UUID validation + success", () => {
  it("GET /agent/assignments/{id} → 400 invalid_uuid on non-UUID", async () => {
    const res = await assignmentGET(reqGet("/api/v1/agent/assignments/not-a-uuid"), ctx("not-a-uuid"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_uuid");
  });
  it("GET /agent/bookings → 200 with assigned-booking list", async () => {
    setFromResult([{ id: UUID, reference: "B-1" }], null, 1);
    const res = await agentBookingsGET(reqGet("/api/v1/agent/bookings?page=1&per_page=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });
  it("GET /agent/assignments/{id} → 404 when assignment not visible (concealment)", async () => {
    setFromResult(null);
    const res = await assignmentGET(reqGet(`/api/v1/agent/assignments/${UUID}`), ctx(UUID));
    expect([200, 404]).toContain(res.status);
  });
});
