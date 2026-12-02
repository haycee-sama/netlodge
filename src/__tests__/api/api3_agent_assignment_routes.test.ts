/**
 * API-3 — Agent assignment accept/reject route regression tests.
 * ===========================================================================
 * Vitest unit tests (mocked supabase) covering the non-DB rows of the
 * §14.8 matrix:
 *   - Auth gating (401/403 before RPC).
 *   - Validation (malformed UUID, reason > 500 chars).
 *   - Error mapping by SQLSTATE: 42501/P0002 -> 404, 55006 -> 409,
 *     22023 -> 400, unknown -> 500.
 *   - No false-success: HTTP 200 ONLY when error falsy AND data present.
 *   - No swallowed errors: every RPC error -> non-200.
 *   - No client-supplied identity: profileId never passed to RPC; RPC args
 *     are exactly { p_assignment_id } (accept) / { p_assignment_id, p_reason }
 *     (reject).
 *   - Success body shape + correlationId envelope.
 *
 * Live-DB rows of the matrix (agent isolation, concurrency, audit consistency,
 * RLS-unchanged) are covered by scripts/db/validate_0116_agent_assignment_rpc.py.
 *
 * No real database, no live providers, no writes.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => null),
}));

const MOCK_AUTH = { user: { id: "auth-user-1" }, profileId: "profile-1" };

vi.mock("@/lib/auth/authorization", () => ({
  requireAccountActive: vi.fn(async () => MOCK_AUTH),
  requireAuth: vi.fn(async () => MOCK_AUTH),
  AuthError: class AuthError extends Error {
    constructor(public status: number, msg: string) {
      super(msg);
    }
  },
}));

let mockRpc: ReturnType<typeof vi.fn>;
let mockClient: { rpc: ReturnType<typeof vi.fn> };
vi.mock("@/lib/supabase/typed-server", () => ({
  createTypedClient: vi.fn(async () => mockClient),
}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

beforeEach(() => {
  mockRpc = vi.fn(async () => ({ data: null, error: null }));
  mockClient = { rpc: mockRpc };
});

function jsonBody(r: Response) {
  return r.json() as Promise<{
    data?: unknown;
    error?: { code: string; message: string; correlationId: string };
  }>;
}

const AGENT_ID = "41111111-1111-4111-8111-111111111111";

// ===========================================================================
// accept route
// ===========================================================================
describe("accept route", () => {
  const callAccept = async (id: string = AGENT_ID) => {
    const { POST } = await import("@/app/api/v1/agent/assignments/[id]/accept/route");
    const req = new Request(`http://localhost/api/v1/agent/assignments/${id}/accept`, {
      method: "POST",
    });
    return POST(req as Request, { params: Promise.resolve({ id }) });
  };

  it("returns 200 with {accepted:true, assignment_id} on success", async () => {
    mockRpc.mockResolvedValue({ data: AGENT_ID, error: null });
    const r = await callAccept();
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual({ accepted: true, assignment_id: AGENT_ID });
  });

  it("passes ONLY p_assignment_id to the RPC (no client-supplied identity)", async () => {
    mockRpc.mockResolvedValue({ data: AGENT_ID, error: null });
    await callAccept();
    expect(mockRpc).toHaveBeenCalledWith("accept_assignment", {
      p_assignment_id: AGENT_ID,
    });
  });

  it("maps 42501 (not your assignment) -> 404 not_found (concealment)", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "Not your assignment" },
    });
    const r = await callAccept();
    expect(r.status).toBe(404);
    const body = await jsonBody(r);
    expect(body.error?.code).toBe("not_found");
    expect(body.error?.message).toBe("Resource not available");
  });

  it("maps P0002 (not found) -> 404 not_found", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "P0002", message: "Assignment not found" },
    });
    const r = await callAccept();
    expect(r.status).toBe(404);
    expect((await jsonBody(r)).error?.code).toBe("not_found");
  });

  it("maps 55006 (wrong status) -> 409 conflict with status phrase", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "55006", message: "Assignment is not pending (status: approved)" },
    });
    const r = await callAccept();
    expect(r.status).toBe(409);
    const body = await jsonBody(r);
    expect(body.error?.code).toBe("conflict");
    expect(body.error?.message).toContain("already approved");
  });

  it("maps 55006 with revoked status -> 409 'no longer pending (revoked)'", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "55006", message: "Assignment is not pending (status: revoked)" },
    });
    const r = await callAccept();
    expect(r.status).toBe(409);
    expect((await jsonBody(r)).error?.message).toContain("revoked");
  });

  it("maps unknown SQLSTATE -> 500 internal_error (not 200, not swallowed)", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "something broke" },
    });
    const r = await callAccept();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error?.code).toBe("internal_error");
  });

  it("never returns 200 when error is present even if data is set", async () => {
    mockRpc.mockResolvedValue({ data: AGENT_ID, error: { code: "55006", message: "x" } });
    const r = await callAccept();
    expect(r.status).toBe(409);
  });

  it("never returns 200 when error is null but data is null (defensive guard C5)", async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    const r = await callAccept();
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error?.code).toBe("internal_error");
    // Generic message — no raw database detail leaked.
    expect(body.error?.message).toBe("Could not complete the request");
  });

  it("never returns 200 when error is null but data is empty string (defensive guard C5)", async () => {
    mockRpc.mockResolvedValue({ data: "", error: null });
    const r = await callAccept();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error?.code).toBe("internal_error");
  });

  it("rejects malformed UUID -> 400 invalid_uuid (RPC not called)", async () => {
    const r = await callAccept("not-a-uuid");
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("invalid_uuid");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated (requireAccountActive throws before RPC)", async () => {
    const { requireAccountActive } = await import("@/lib/auth/authorization");
    vi.mocked(requireAccountActive).mockRejectedValueOnce(
      Object.assign(new Error("Authentication required"), { status: 401 }),
    );
    const r = await callAccept();
    expect(r.status).toBe(401);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("returns 403 when account suspended (before RPC)", async () => {
    const { requireAccountActive } = await import("@/lib/auth/authorization");
    vi.mocked(requireAccountActive).mockRejectedValueOnce(
      Object.assign(new Error("Account is not active"), { status: 403 }),
    );
    const r = await callAccept();
    expect(r.status).toBe(403);
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// reject route
// ===========================================================================
describe("reject route", () => {
  const callReject = async (id: string = AGENT_ID, body?: unknown) => {
    const { POST } = await import("@/app/api/v1/agent/assignments/[id]/reject/route");
    const req = new Request(`http://localhost/api/v1/agent/assignments/${id}/reject`, {
      method: "POST",
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return POST(req as Request, { params: Promise.resolve({ id }) });
  };

  it("returns 200 with {rejected:true, assignment_id} on success (no reason)", async () => {
    mockRpc.mockResolvedValue({ data: AGENT_ID, error: null });
    const r = await callReject();
    expect(r.status).toBe(200);
    const body = await jsonBody(r);
    expect(body.data).toEqual({ rejected: true, assignment_id: AGENT_ID });
  });

  it("passes p_assignment_id + p_reason when reason supplied (no identity)", async () => {
    mockRpc.mockResolvedValue({ data: AGENT_ID, error: null });
    await callReject(AGENT_ID, { reason: "Too far" });
    expect(mockRpc).toHaveBeenCalledWith("reject_assignment", {
      p_assignment_id: AGENT_ID,
      p_reason: "Too far",
    });
  });

  it("omits p_reason when no body supplied", async () => {
    mockRpc.mockResolvedValue({ data: AGENT_ID, error: null });
    await callReject();
    expect(mockRpc).toHaveBeenCalledWith("reject_assignment", {
      p_assignment_id: AGENT_ID,
    });
  });

  it("rejects reason > 500 chars -> 400 validation_failed (RPC not called)", async () => {
    const r = await callReject(AGENT_ID, { reason: "x".repeat(501) });
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("validation_failed");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("maps 22023 (DB reason-length bound) -> 400 validation_failed", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Reason too long" },
    });
    const r = await callReject();
    expect(r.status).toBe(400);
    expect((await jsonBody(r)).error?.code).toBe("validation_failed");
  });

  it("maps 42501 -> 404 concealment", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "Not your assignment" },
    });
    const r = await callReject();
    expect(r.status).toBe(404);
  });

  it("maps 55006 -> 409 conflict", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "55006", message: "Assignment is not pending (status: rejected)" },
    });
    const r = await callReject();
    expect(r.status).toBe(409);
    expect((await jsonBody(r)).error?.message).toContain("already rejected");
  });

  it("rejects malformed UUID -> 400 (RPC not called)", async () => {
    const r = await callReject("nope");
    expect(r.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("never returns 200 when error present", async () => {
    mockRpc.mockResolvedValue({ data: AGENT_ID, error: { code: "55006", message: "x" } });
    const r = await callReject();
    expect(r.status).toBe(409);
  });

  it("never returns 200 when error is null but data is null (defensive guard C5)", async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    const r = await callReject();
    expect(r.status).toBe(500);
    const body = await jsonBody(r);
    expect(body.error?.code).toBe("internal_error");
    expect(body.error?.message).toBe("Could not complete the request");
  });

  it("never returns 200 when error is null but data is empty string (defensive guard C5)", async () => {
    mockRpc.mockResolvedValue({ data: "", error: null });
    const r = await callReject();
    expect(r.status).toBe(500);
    expect((await jsonBody(r)).error?.code).toBe("internal_error");
  });

  it("maps unknown SQLSTATE -> 500", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "boom" },
    });
    const r = await callReject();
    expect(r.status).toBe(500);
  });
});
