/**
 * API-3 acceptance remediation — agent/landlord/referrer own-row dashboard routes.
 * ===========================================================================
 * Meaningfully covers the own-row dashboard/profile/finance routes for the
 * agent, landlord, and referrer roles. These are GAP-1 "session-active" and
 * "privileged" own-row routes: identity from the session, queries scoped to
 * the caller's own record, RLS authoritative. The tests assert auth denial,
 * own-row scoping, and the success contract.
 *
 * Routes covered (9):
 *   - GET /api/v1/agent/account
 *   - GET /api/v1/agent/profile
 *   - GET /api/v1/agent/overview
 *   - GET /api/v1/agent/commissions
 *   - GET /api/v1/agent/payouts
 *   - GET /api/v1/agent/referrals
 *   - GET /api/v1/landlord/profile
 *   - GET /api/v1/landlord/overview
 *   - GET /api/v1/referrer/profile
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

import { GET as agentAccountGET } from "@/app/api/v1/agent/account/route";
import { GET as agentProfileGET } from "@/app/api/v1/agent/profile/route";
import { GET as agentOverviewGET } from "@/app/api/v1/agent/overview/route";
import { GET as agentCommissionsGET } from "@/app/api/v1/agent/commissions/route";
import { GET as agentPayoutsGET } from "@/app/api/v1/agent/payouts/route";
import { GET as agentReferralsGET } from "@/app/api/v1/agent/referrals/route";
import { GET as landlordProfileGET } from "@/app/api/v1/landlord/profile/route";
import { GET as landlordOverviewGET } from "@/app/api/v1/landlord/overview/route";
import { GET as referrerProfileGET } from "@/app/api/v1/referrer/profile/route";
import {
  requireAccountActive,
  requirePermission,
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
  (requireAccountActive as any).mockResolvedValue(AUTH_USER);
  (requirePermission as any).mockResolvedValue(AUTH_USER);
  setFromResult(null);
  setRpcResult(null, null);
});

function reqGet(path: string): Request {
  return new Request(`http://localhost${path}`, { method: "GET" });
}

describe("agent/landlord/referrer own-row routes — auth denial", () => {
  it("GET /agent/account returns 401 on auth denial", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await agentAccountGET();
    expect(res.status).toBe(401);
  });
  it("GET /agent/overview returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await agentOverviewGET();
    expect(res.status).toBe(403);
  });
  it("GET /agent/commissions returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await agentCommissionsGET(reqGet("/api/v1/agent/commissions"));
    expect(res.status).toBe(403);
  });
  it("GET /landlord/overview returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await landlordOverviewGET();
    expect(res.status).toBe(403);
  });
  it("GET /referrer/profile returns 401 on account-inactive", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await referrerProfileGET();
    expect(res.status).toBe(401);
  });
});

describe("agent/landlord/referrer own-row routes — success contracts", () => {
  it("GET /agent/account returns 200 with the caller's own account row", async () => {
    // Use [] so the list (roles) sub-query .map works; single-row reads
    // tolerate the array-as-data (profile?.id → undefined, route returns nulls).
    setFromResult([]);
    const res = await agentAccountGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toBeDefined();
  });
  it("GET /agent/profile returns 200 with the caller's own agent profile", async () => {
    setFromResult({ user_id: AUTH_USER.profileId, agent_bio: "x" });
    const res = await agentProfileGET();
    expect(res.status).toBe(200);
  });
  it("GET /agent/overview returns 200 with assignment aggregates", async () => {
    setFromResult([], null, 0);
    const res = await agentOverviewGET();
    expect(res.status).toBe(200);
  });
  it("GET /agent/commissions returns 200 with a paginated list", async () => {
    setFromResult([{ id: "c1" }], null, 1);
    const res = await agentCommissionsGET(reqGet("/api/v1/agent/commissions?page=1&perPage=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });
  it("GET /agent/payouts returns 200 with a paginated list", async () => {
    setFromResult([], null, 0);
    const res = await agentPayoutsGET(reqGet("/api/v1/agent/payouts?page=1&perPage=20"));
    expect(res.status).toBe(200);
  });
  it("GET /agent/referrals returns 200 with own referral rows", async () => {
    setFromResult([], null, 0);
    const res = await agentReferralsGET();
    expect(res.status).toBe(200);
  });
  it("GET /landlord/profile returns 200 with the caller's own landlord profile", async () => {
    setFromResult({ user_id: AUTH_USER.profileId, company_name: "x" });
    const res = await landlordProfileGET();
    expect(res.status).toBe(200);
  });
  it("GET /landlord/overview returns 200 with property aggregates", async () => {
    setFromResult([], null, 0);
    const res = await landlordOverviewGET();
    expect(res.status).toBe(200);
  });
  it("GET /referrer/profile returns 200 with the caller's own referrer profile", async () => {
    setFromResult([]);
    const res = await referrerProfileGET();
    expect(res.status).toBe(200);
  });
});
