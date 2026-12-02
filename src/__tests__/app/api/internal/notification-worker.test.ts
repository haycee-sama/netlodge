/**
 * API-3 acceptance remediation — internal notification-worker coverage.
 * ===========================================================================
 * Meaningfully covers POST + GET /api/internal/notification-worker for the
 * WORKER_SECRET auth gate, the idle-queue contract, the claim-failure 500,
 * and the GET health-check contract. No real database. The Supabase service
 * client is mocked. WORKER_SECRET is a SYNTHETIC value.
 *
 * Per-event delivery (processEvent) is NOT exercised here — it requires a
 * full notification + storage + email-delivery fixture and is covered by the
 * 33 blocked live-integration tests. This file covers the worker's
 * entry-level auth + queue-state contracts that can be safely mocked.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SYNTHETIC_WORKER_SECRET = "synthetic-worker-secret-for-unit-tests-only";

const testState = vi.hoisted(() => ({
  // rpc results keyed by name.
  rpcResults: {} as Record<string, { data: unknown; error: unknown }>,
  // GET health-check counts per status filter.
  getCounts: { pending: 0, processing: 0, delivered: 0 },
}));

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    from: (_table: string) => ({
      select: () => ({
        // GET health check: .in(...).then or .eq(...).then
        in: () => Promise.resolve({ count: testState.getCounts.pending, error: null }),
        eq: (_col: string, val: string) =>
          Promise.resolve({
            count:
              val === "processing"
                ? testState.getCounts.processing
                : val === "delivered"
                  ? testState.getCounts.delivered
                  : 0,
            error: null,
          }),
      }),
    }),
    rpc: (name: string) => {
      const r =
        testState.rpcResults[name] ?? { data: null, error: null };
      return Promise.resolve(r);
    },
  }),
}));

import { POST, GET } from "@/app/api/internal/notification-worker/route";

function authedPost(url: string): Request {
  return new Request(url, {
    method: "POST",
    headers: { "x-worker-secret": SYNTHETIC_WORKER_SECRET },
  });
}
function authedGet(url: string): Request {
  return new Request(url, {
    headers: { "x-worker-secret": SYNTHETIC_WORKER_SECRET },
  });
}
function unauthed(url: string, method = "POST"): Request {
  return new Request(url, { method });
}

beforeEach(() => {
  testState.rpcResults = {};
  testState.getCounts = { pending: 0, processing: 0, delivered: 0 };
  process.env.WORKER_SECRET = SYNTHETIC_WORKER_SECRET;
  delete process.env.SUPABASE_SECRET_KEY;
});

afterEach(() => {
  delete process.env.WORKER_SECRET;
});

describe("internal notification-worker — authentication", () => {
  it("POST returns 401 without x-worker-secret", async () => {
    const res = await POST(unauthed("http://localhost/api/internal/notification-worker"));
    expect(res.status).toBe(401);
  });
  it("POST returns 401 with a wrong secret", async () => {
    const req = new Request("http://localhost/api/internal/notification-worker", {
      method: "POST",
      headers: { "x-worker-secret": "wrong" },
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });
  it("GET returns 401 without x-worker-secret", async () => {
    const res = await GET(unauthed("http://localhost/api/internal/notification-worker", "GET"));
    expect(res.status).toBe(401);
  });
  it("POST returns 401 when no secret is configured at all", async () => {
    delete process.env.WORKER_SECRET;
    const res = await POST(authedPost("http://localhost/api/internal/notification-worker"));
    expect(res.status).toBe(401);
  });
});

describe("internal notification-worker — POST queue contracts", () => {
  it("reports idle when no events are claimed", async () => {
    testState.rpcResults = {
      recover_stalled_outbox_events: { data: null, error: null },
      claim_outbox_events: { data: [], error: null },
    };
    const res = await POST(authedPost("http://localhost/api/internal/notification-worker"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("idle");
    expect(body.claimed).toBe(0);
    expect(body.delivered).toBe(0);
  });

  it("returns 500 when claim_outbox_events errors (claim failure); no raw error message in body, correlationId returned", async () => {
    testState.rpcResults = {
      recover_stalled_outbox_events: { data: null, error: null },
      claim_outbox_events: {
        data: null,
        error: { message: "claim failed: Bearer eyJabc.def.ghi leaked" },
      },
    };
    const res = await POST(authedPost("http://localhost/api/internal/notification-worker"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Claim failed");
    // API-3 A3: the raw DB/provider message is NO LONGER echoed in the HTTP
    // body (the previous `detail` field is removed). Only a stable code +
    // correlationId are returned; the full error is logged server-side
    // (safely serialized by the logger's serializeErr).
    const detail = JSON.stringify(body);
    expect(detail).not.toContain("eyJabc.def.ghi");
    expect(detail).not.toContain("claim failed");
    expect(detail).not.toContain("Bearer");
    expect(body.correlationId).toEqual(expect.any(String));
    expect(res.headers.get("x-correlation-id")).toBe(body.correlationId);
  });
});

describe("internal notification-worker — GET health check", () => {
  it("returns aggregate queue counts (no recipient identifiers)", async () => {
    testState.getCounts = { pending: 5, processing: 2, delivered: 100 };
    const res = await GET(authedGet("http://localhost/api/internal/notification-worker"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ pending: 5, processing: 2, delivered: 100 });
    // No payload/recipient fields leaked.
    expect(Object.keys(body).sort()).toEqual(
      ["delivered", "pending", "processing"].sort(),
    );
  });
});
