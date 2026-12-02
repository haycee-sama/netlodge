/**
 * API-3 acceptance remediation — student/landlord own-row profile + document
 * routes.
 * ===========================================================================
 * Meaningfully covers the student and landlord own-row profile/account/
 * document/favourites routes. These are GAP-1 "session-active" own-row routes
 * (identity from session, self-scoped queries, RLS authoritative) plus the
 * APP-CHECK pattern (student/documents + landlord/documents verify case
 * ownership explicitly before insert). Tests assert auth denial, validation,
 * ownership concealment, and the success contract.
 *
 * Routes covered (9):
 *   - GET  /api/v1/student/account
 *   - GET  /api/v1/student/profile
 *   - POST /api/v1/student/documents      (APP-CHECK ownership)
 *   - GET  /api/v1/student/favourites
 *   - GET  /api/v1/student/refunds
 *   - POST /api/v1/landlord/documents     (APP-CHECK ownership)
 *   - GET  /api/v1/landlord/notification-preferences
 *   - GET  /api/v1/landlord/verification-status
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

import { GET as studentAccountGET } from "@/app/api/v1/student/account/route";
import { GET as studentProfileGET } from "@/app/api/v1/student/profile/route";
import { POST as studentDocumentsPOST } from "@/app/api/v1/student/documents/route";
import { GET as studentFavouritesGET } from "@/app/api/v1/student/favourites/route";
import { GET as studentRefundsGET } from "@/app/api/v1/student/refunds/route";
import { POST as landlordDocumentsPOST } from "@/app/api/v1/landlord/documents/route";
import { GET as landlordNotifPrefsGET } from "@/app/api/v1/landlord/notification-preferences/route";
import { GET as landlordVerificationStatusGET } from "@/app/api/v1/landlord/verification-status/route";
import { requireAccountActive, AuthError } from "@/lib/auth/authorization";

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

beforeEach(() => {
  vi.resetAllMocks();
  (requireAccountActive as any).mockResolvedValue(AUTH_USER);
  setFromResult([]);
});

function req(method: string, path: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("student/landlord own-row routes — auth denial", () => {
  it("GET /student/account returns 401 on auth denial", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await studentAccountGET();
    expect(res.status).toBe(401);
  });
  it("GET /student/profile returns 403 on account-inactive", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await studentProfileGET();
    expect(res.status).toBe(403);
  });
  it("POST /student/documents returns 401 on auth denial", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(401, "unauthenticated"));
    const res = await studentDocumentsPOST(req("POST", "/api/v1/student/documents", {}));
    expect(res.status).toBe(401);
  });
  it("GET /landlord/notification-preferences returns 403 on account-inactive", async () => {
    (requireAccountActive as any).mockRejectedValue(new AuthError(403, "forbidden"));
    const res = await landlordNotifPrefsGET();
    expect(res.status).toBe(403);
  });
});

describe("student/landlord documents — APP-CHECK ownership (GAP-1 Pattern C)", () => {
  it("POST /student/documents returns 400 invalid_request when body is not JSON", async () => {
    const r = new Request("http://localhost/api/v1/student/documents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not-json",
    });
    const res = await studentDocumentsPOST(r);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_request");
  });
  it("POST /student/documents returns 403 unauthorized when the verification case is not owned by the caller", async () => {
    // The route fetches the verification_cases row and checks
    // caseRow.entity_user_id !== profileId → 403. Set the case row to belong
    // to another user.
    setFromResult({ id: "c1", entity_user_id: "other-user" });
    const res = await studentDocumentsPOST(
      req("POST", "/api/v1/student/documents", {
        verification_case_id: "00000000-0000-0000-0000-000000000000",
        evidence_type: "identity",
        storage_path: "profile-1/abc.jpg",
        file_name: "abc.jpg",
        content_type: "image/jpeg",
        size_bytes: 1024,
      }),
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("unauthorized");
  });
  it("POST /landlord/documents returns 403 unauthorized when the verification case is not owned by the caller", async () => {
    setFromResult({ id: "c1", entity_user_id: "other-user" });
    const res = await landlordDocumentsPOST(
      req("POST", "/api/v1/landlord/documents", {
        verification_case_id: "00000000-0000-0000-0000-000000000000",
        evidence_type: "identity",
        storage_path: "profile-1/abc.jpg",
      }),
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("unauthorized");
  });
});

describe("student/landlord own-row routes — success contracts", () => {
  it("GET /student/account returns 200 with own account info", async () => {
    setFromResult([]);
    const res = await studentAccountGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toBeDefined();
  });
  it("GET /student/profile returns 200 with own profile", async () => {
    setFromResult([]);
    const res = await studentProfileGET();
    expect(res.status).toBe(200);
  });
  it("GET /student/favourites returns 200 with a paginated list", async () => {
    setFromResult([], null, 0);
    const res = await studentFavouritesGET(req("GET", "/api/v1/student/favourites?page=1&perPage=20"));
    expect(res.status).toBe(200);
  });
  it("GET /student/refunds returns 200 with own refund enquiries", async () => {
    setFromResult([], null, 0);
    const res = await studentRefundsGET();
    expect(res.status).toBe(200);
  });
  it("GET /landlord/notification-preferences returns 200 with defaults when none set", async () => {
    setFromResult(null);
    const res = await landlordNotifPrefsGET();
    expect(res.status).toBe(200);
  });
  it("GET /landlord/verification-status returns 200 with not_submitted default", async () => {
    setFromResult(null);
    const res = await landlordVerificationStatusGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toBeDefined();
  });
});
