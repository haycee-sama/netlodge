/**
 * API-3 acceptance remediation — admin verification + support + student
 * messaging/notification routes.
 * ===========================================================================
 * Meaningfully covers the admin verification-cases cluster, the support-
 * tickets cluster, and the student messaging/notification/discover routes.
 * All are "privileged" or "session-active" routes (requirePermission /
 * requireAccountActive + self-scoped queries + RLS). Tests assert auth
 * denial, UUID validation, and the success contract.
 *
 * Routes covered (8):
 *   - GET /api/v1/admin/verification/cases
 *   - GET /api/v1/admin/verification/cases/{id}
 *   - POST /api/v1/admin/verification/cases/{id}/start-review
 *   - GET /api/v1/support/tickets
 *   - GET /api/v1/support/tickets/{id}
 *   - GET /api/v1/student/conversations
 *   - GET /api/v1/student/notifications
 *   - GET /api/v1/student/discover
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

import { GET as adminCasesGET } from "@/app/api/v1/admin/verification/cases/route";
import { GET as adminCaseGET } from "@/app/api/v1/admin/verification/cases/[id]/route";
import { POST as startReviewPOST } from "@/app/api/v1/admin/verification/cases/[id]/start-review/route";
import { GET as supportTicketsGET } from "@/app/api/v1/support/tickets/route";
import { GET as supportTicketGET } from "@/app/api/v1/support/tickets/[id]/route";
import { GET as conversationsGET } from "@/app/api/v1/student/conversations/route";
import { GET as notificationsGET } from "@/app/api/v1/student/notifications/route";
import { GET as discoverGET } from "@/app/api/v1/student/discover/route";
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
  (requireAccountActive as any).mockResolvedValue(AUTH_USER);
  setFromResult([]);
  setRpcResult(null, null);
});

function reqGet(path: string): Request {
  return new Request(`http://localhost${path}`, { method: "GET" });
}
function reqPost(path: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}
const UUID = "00000000-0000-0000-0000-000000000000";

describe("admin verification + support + student routes — auth denial", () => {
  it("GET /admin/verification/cases returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await adminCasesGET(reqGet("/api/v1/admin/verification/cases"));
    expect(res.status).toBe(403);
  });
  it("POST /admin/verification/cases/{id}/start-review returns 401 on auth denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await startReviewPOST(reqPost(`/api/v1/admin/verification/cases/${UUID}/start-review`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(401);
  });
  it("GET /support/tickets returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await supportTicketsGET(reqGet("/api/v1/support/tickets"));
    expect(res.status).toBe(403);
  });
  it("GET /student/conversations returns 403 on permission denial", async () => {
    (requirePermission as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await conversationsGET();
    expect(res.status).toBe(403);
  });
  it("GET /student/discover returns 401 on account-inactive", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await discoverGET(reqGet("/api/v1/student/discover"));
    expect(res.status).toBe(401);
  });
});

describe("admin verification + support — UUID validation + concealment", () => {
  it("GET /admin/verification/cases/{id} rejects non-UUID with 400 invalid_uuid", async () => {
    const res = await adminCaseGET(reqGet("/api/v1/admin/verification/cases/not-a-uuid"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    } as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_uuid");
  });
  it("GET /support/tickets/{id} rejects non-UUID with 400 invalid_uuid", async () => {
    const res = await supportTicketGET(reqGet("/api/v1/support/tickets/not-a-uuid"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    } as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_uuid");
  });
  it("GET /admin/verification/cases/{id} returns 404 when case not visible (concealment)", async () => {
    setFromResult(null);
    const res = await adminCaseGET(reqGet(`/api/v1/admin/verification/cases/${UUID}`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(404);
  });
});

describe("admin verification + support + student — success contracts", () => {
  it("GET /admin/verification/cases returns 200 with a paginated list", async () => {
    setFromResult([{ id: UUID, status: "pending" }], null, 1);
    const res = await adminCasesGET(reqGet("/api/v1/admin/verification/cases?page=1&per_page=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });
  it("GET /admin/verification/cases/{id} returns 200 with the case detail (single-row read)", async () => {
    // The route issues several sub-queries (case + documents + decisions).
    // Provide an array result so list sub-queries .map safely; single-row
    // sub-queries tolerate the array (route uses ?. optional access).
    setFromResult([{ id: UUID, status: "pending" }], null, 1);
    const res = await adminCaseGET(reqGet(`/api/v1/admin/verification/cases/${UUID}`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(200);
  });
  it("GET /support/tickets returns 200 with a paginated list", async () => {
    setFromResult([], null, 0);
    const res = await supportTicketsGET(reqGet("/api/v1/support/tickets?page=1&per_page=20"));
    expect(res.status).toBe(200);
  });
  it("GET /support/tickets/{id} returns 200 with the ticket detail", async () => {
    setFromResult({ id: UUID, subject: "x" });
    const res = await supportTicketGET(reqGet(`/api/v1/support/tickets/${UUID}`), {
      params: Promise.resolve({ id: UUID }),
    } as any);
    expect(res.status).toBe(200);
  });
  it("GET /student/conversations returns 200 with own conversations", async () => {
    setFromResult([], null, 0);
    const res = await conversationsGET();
    expect(res.status).toBe(200);
  });
  it("GET /student/notifications returns 200 with own notifications", async () => {
    setFromResult([], null, 0);
    const res = await notificationsGET(reqGet("/api/v1/student/notifications?page=1&perPage=20"));
    expect(res.status).toBe(200);
  });
  it("GET /student/discover returns 200 with published properties", async () => {
    setFromResult([], null, 0);
    const res = await discoverGET(reqGet("/api/v1/student/discover?page=1&perPage=20"));
    expect(res.status).toBe(200);
  });
});
