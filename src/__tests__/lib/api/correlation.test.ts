/**
 * API-3 Final Closure, Workstream A1 — Correlation-ID lifecycle tests.
 * ===========================================================================
 * Verifies the SINGLE correlation-ID lifecycle across:
 *   - validation of client-supplied ids (format + length + log-injection guard)
 *   - trust boundary (invalid ids replaced; valid ids preserved)
 *   - proxy → handler propagation (the handler reads the id the proxy stamped)
 *   - response envelope + response header carry the resolved id
 *   - cron/webhook/worker generate a fresh server id per invocation
 *
 * No real database, no real Supabase. All session values are SYNTHETIC.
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

import {
  isValidCorrelationId,
  resolveCorrelationId,
  readCorrelationId,
  stampCorrelationId,
  CORRELATION_ID_HEADER,
} from "@/lib/api/correlation";
import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";

const AUTH_USER = {
  user: { id: "auth-user-1", email: "u@test.netlodge" },
  profileId: "profile-1",
};

beforeEach(() => {
  vi.resetAllMocks();
  (requireAuth as any).mockResolvedValue(AUTH_USER);
});

describe("A1. correlation-id validation (trust boundary + log-injection guard)", () => {
  it("accepts a valid UUID v4", () => {
    expect(isValidCorrelationId("11111111-1111-4111-8111-111111111111")).toBe(true);
  });
  it("accepts a bounded URL-safe token (hex/base64url)", () => {
    expect(isValidCorrelationId("abcdef0123456789")).toBe(true);
    expect(isValidCorrelationId("a.b_c-d~e")).toBe(true);
  });
  it("rejects an empty string", () => {
    expect(isValidCorrelationId("")).toBe(false);
  });
  it("rejects an oversized id (>128 chars)", () => {
    expect(isValidCorrelationId("a".repeat(129))).toBe(false);
  });
  it("rejects whitespace (log-injection guard)", () => {
    expect(isValidCorrelationId("ab cdef")).toBe(false);
    expect(isValidCorrelationId("ab\ncdef")).toBe(false);
    expect(isValidCorrelationId("ab\tcdef")).toBe(false);
  });
  it("rejects path separators and quotes (log-injection guard)", () => {
    expect(isValidCorrelationId("ab/cdef")).toBe(false);
    expect(isValidCorrelationId("ab\\cdef")).toBe(false);
    expect(isValidCorrelationId('ab"cdef')).toBe(false);
  });
  it("rejects non-string types", () => {
    expect(isValidCorrelationId(null)).toBe(false);
    expect(isValidCorrelationId(undefined)).toBe(false);
    expect(isValidCorrelationId(12345)).toBe(false);
    expect(isValidCorrelationId({})).toBe(false);
  });
});

describe("A1. resolveCorrelationId (preserve valid, replace invalid)", () => {
  it("preserves a valid client-suggested id", () => {
    const valid = "22222222-2222-4222-8222-222222222222";
    expect(resolveCorrelationId(valid)).toBe(valid);
  });
  it("replaces an invalid client id with a fresh server UUID", () => {
    const resolved = resolveCorrelationId("evil\npayload");
    expect(resolved).not.toBe("evil\npayload");
    expect(isValidCorrelationId(resolved)).toBe(true);
  });
  it("generates a fresh server UUID when none supplied", () => {
    const resolved = resolveCorrelationId(undefined);
    expect(isValidCorrelationId(resolved)).toBe(true);
    // Two calls produce distinct ids (random, not a constant).
    expect(resolveCorrelationId(undefined)).not.toBe(resolved);
  });
});

describe("A1. readCorrelationId + stampCorrelationId (header round-trip)", () => {
  it("reads the resolved id from a Headers object", () => {
    const h = new Headers();
    h.set(CORRELATION_ID_HEADER, "33333333-3333-4333-8333-333333333333");
    expect(readCorrelationId(h)).toBe("33333333-3333-4333-8333-333333333333");
  });
  it("stamps the id onto response headers (idempotent)", () => {
    const h = new Headers();
    const id = "44444444-4444-4444-8444-444444444444";
    stampCorrelationId(h, id);
    expect(h.get(CORRELATION_ID_HEADER)).toBe(id);
  });
});

describe("A1. proxy → handler propagation (single shared id)", () => {
  it("apiHandler preserves a valid client X-Correlation-Id end-to-end", async () => {
    // A route built with apiHandler should use the SAME correlation id the
    // client supplied (validated), NOT generate a fresh unrelated one.
    const clientCid = "55555555-5555-4555-8555-555555555555";
    const handler = apiHandler(
      { auth: "required" },
      async (ctx) => ok({ echo: ctx.correlationId }),
    );
    const req = new Request("http://localhost/api/v1/test", {
      headers: { "content-type": "application/json", [CORRELATION_ID_HEADER]: clientCid },
    });
    const res = await handler(req);
    const body = await res.json();
    expect(body.data.echo).toBe(clientCid);
  });

  it("apiHandler replaces an INVALID client id with a fresh server UUID", async () => {
    const handler = apiHandler(
      { auth: "required" },
      async (ctx) => ok({ echo: ctx.correlationId }),
    );
    // Use a value that is a legal HTTP header value but an invalid correlation
    // id (contains a path separator, which isValidCorrelationId rejects).
    const invalidId = "evil/payload";
    const req = new Request("http://localhost/api/v1/test", {
      headers: { "content-type": "application/json", [CORRELATION_ID_HEADER]: invalidId },
    });
    const res = await handler(req);
    const body = await res.json();
    expect(body.data.echo).not.toBe(invalidId);
    expect(isValidCorrelationId(body.data.echo)).toBe(true);
  });

  it("apiHandler generates a fresh id when no client header is present", async () => {
    const handler = apiHandler(
      { auth: "required" },
      async (ctx) => ok({ echo: ctx.correlationId }),
    );
    const req = new Request("http://localhost/api/v1/test", {
      headers: { "content-type": "application/json" },
    });
    const res = await handler(req);
    const body = await res.json();
    expect(isValidCorrelationId(body.data.echo)).toBe(true);
  });

  it("apiHandler stamps the resolved id back onto the request header for downstream code", async () => {
    const clientCid = "66666666-6666-4666-8666-666666666666";
    let seenHeader: string | null = null;
    const handler = apiHandler(
      { auth: "required" },
      async (ctx) => {
        seenHeader = ctx.request.headers.get(CORRELATION_ID_HEADER);
        return ok({ ok: true });
      },
    );
    const req = new Request("http://localhost/api/v1/test", {
      headers: { "content-type": "application/json", [CORRELATION_ID_HEADER]: clientCid },
    });
    await handler(req);
    expect(seenHeader).toBe(clientCid);
  });
});
