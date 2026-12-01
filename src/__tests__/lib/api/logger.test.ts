/**
 * API-3 Batch 1 — Structured logging foundation tests.
 * ===========================================================================
 * Covers the 12 required scenarios from the task directive §7:
 *   1.  JSON structured output
 *   2.  Log levels
 *   3.  Correlation ID propagation
 *   4.  Error serialization (safe — no raw message/details/hint)
 *   5.  Nested sensitive-field redaction
 *   6.  Authorization-header + cookie redaction
 *   7.  Password / token / service-role key redaction
 *   8.  KYC + payment-related sensitive data protection
 *   9.  No duplicate exception logging (withErrorHandling logs once)
 *   10. Compatibility with existing withErrorHandling + apiHandler
 *   11. Existing client-facing error contracts remain unchanged
 *   12. No logger dependency leaks into browser bundles (server-only gate)
 *
 * All secret values are SYNTHETIC (clearly fake, not valid against any real
 * provider). No real credentials appear in this file.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

// `server-only` throws outside a Next server context; mock it (existing pattern).
vi.mock("server-only", () => ({}));

// apiHandler-compat test (#10) needs these hoisted to top level.
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => null) }));
vi.mock("@/lib/auth/authorization", () => ({
  requireAuth: vi.fn(async () => ({ user: { id: "u1", email: "t@t.test" }, profileId: "p1" })),
  requirePermission: vi.fn(async () => ({ user: { id: "u1", email: "t@t.test" }, profileId: "p1" })),
  getCurrentUser: vi.fn(async () => null),
}));
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/api/client-ip", () => ({ getClientIp: vi.fn(() => "127.0.0.1") }));

import {
  createCapturedLogger,
  createRequestLogger,
  setLogDestination,
  getRootLogger,
} from "@/lib/api/logger";

/** Helper: assert a value is "***" (the redaction censor). */
function isRedacted(v: unknown): boolean {
  return v === "***";
}

/** Captured log entries are loosely-typed JSON objects. */
type LogEntry = Record<string, any>;

describe("API-3 Batch 1 logger — 1. JSON structured output", () => {
  it("emits one JSON object per line with msg, level, time, service", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("hello world", { route: "/test" });
    expect(entries).toHaveLength(1);
    const e = entries[0] as LogEntry;
    // Structured JSON keys present.
    expect(e).toHaveProperty("msg", "hello world");
    expect(e).toHaveProperty("level"); // pino numeric level
    expect(e).toHaveProperty("time"); // ISO timestamp
    expect(e).toHaveProperty("service", "netlodge-api");
    // Caller data merged in.
    expect(e).toHaveProperty("route", "/test");
  });

  it("does not include pid/hostname noise", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("x");
    expect(entries[0]).not.toHaveProperty("pid");
    expect(entries[0]).not.toHaveProperty("hostname");
  });
});

describe("API-3 Batch 1 logger — 2. Log levels", () => {
  it("respects the level threshold: debug emits trace? no; debug? yes", () => {
    const { logger, entries } = createCapturedLogger("debug");
    logger.trace("t");
    logger.debug("d");
    // trace is below debug threshold → not emitted.
    expect(entries.find((e) => e.msg === "t")).toBeUndefined();
    expect(entries.find((e) => e.msg === "d")).toBeDefined();
  });

  it("warn level suppresses info/debug/trace", () => {
    const { logger, entries } = createCapturedLogger("warn");
    logger.info("i");
    logger.debug("d");
    logger.trace("t");
    logger.warn("w");
    logger.error("e");
    expect(entries.map((e) => e.msg)).toEqual(["w", "e"]);
  });

  it("fatal level emits nothing below fatal", () => {
    const { logger, entries } = createCapturedLogger("fatal");
    logger.info("i");
    logger.error("e");
    logger.fatal("f");
    expect(entries.map((e) => e.msg)).toEqual(["f"]);
  });
});

describe("API-3 Batch 1 logger — 3. Correlation ID propagation", () => {
  it("child logger carries correlationId into every line", () => {
    const { logger, entries } = createCapturedLogger("info");
    const reqLogger = logger.child({ correlationId: "cid-abc-123" });
    reqLogger.info("request start");
    reqLogger.error("request failed");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveProperty("correlationId", "cid-abc-123");
    expect(entries[1]).toHaveProperty("correlationId", "cid-abc-123");
  });

  it("createRequestLogger binds correlationId at the root", () => {
    // Use the captured sink via setLogDestination so createRequestLogger
    // (which uses the singleton) writes into our capture.
    const captured: Record<string, unknown>[] = [];
    const sink = {
      write(chunk: string): boolean {
        const line = String(chunk).trim();
        if (line) captured.push(JSON.parse(line));
        return true;
      },
    } as unknown as NodeJS.WritableStream;
    setLogDestination(sink);
    try {
      const logger = createRequestLogger({ correlationId: "cid-xyz-789" });
      logger.info("bound");
      expect(captured[0]).toHaveProperty("correlationId", "cid-xyz-789");
    } finally {
      setLogDestination(null); // restore singleton
    }
  });
});

describe("API-3 Batch 1 logger — 4. Error serialization (safe)", () => {
  it("logs an Error without leaking its raw .message", () => {
    const { logger, entries } = createCapturedLogger("error");
    const err = new Error("relation internal_schema.secret_table does not exist");
    logger.error("boom", { err });
    const line = entries[0] as LogEntry;
    // err is serialized to an object with error_name + stack_summary, but
    // the raw message must NOT appear anywhere in the log line.
    expect(line.err).toHaveProperty("error_name", "Error");
    expect(line.err).toHaveProperty("stack_summary");
    expect(JSON.stringify(line)).not.toContain("internal_schema.secret_table");
    expect(JSON.stringify(line)).not.toContain("does not exist");
  });

  it("serializes a PostgrestError-like object to opaque code only (no message/details/hint)", () => {
    const { logger, entries } = createCapturedLogger("error");
    const pgErr = {
      code: "23505",
      message: "duplicate key value violates secret_constraint",
      details: "Key (email)=(user@x.com) already exists.",
      hint: "internal hint about the index",
    };
    logger.error("dup", { err: pgErr });
    const line = entries[0] as LogEntry;
    // code is emitted (opaque SQLSTATE).
    expect(line.err).toHaveProperty("code", "23505");
    // raw message/details/hint are stripped.
    expect(JSON.stringify(line)).not.toContain("duplicate key value");
    expect(JSON.stringify(line)).not.toContain("already exists");
    expect(JSON.stringify(line)).not.toContain("internal hint");
  });

  it("preserves AuthError .status for diagnostic context", () => {
    const { logger, entries } = createCapturedLogger("error");
    const authErr = Object.assign(new Error("not allowed"), { status: 403 });
    logger.error("denied", { err: authErr });
    expect((entries[0] as LogEntry).err).toHaveProperty("status", 403);
  });

  it("stack_summary is capped at 5 frames and contains only `at ...` lines", () => {
    const { logger, entries } = createCapturedLogger("error");
    const err = new Error("x");
    logger.error("e", { err });
    const frames = (entries[0] as LogEntry)?.err?.stack_summary as unknown[];
    expect(Array.isArray(frames)).toBe(true);
    expect(frames.length).toBeLessThanOrEqual(5);
    expect(frames.every((f) => String(f).startsWith("at "))).toBe(true);
  });
});

describe("API-3 Batch 1 logger — 5. Nested sensitive-field redaction", () => {
  it("redacts sensitive keys at arbitrary nesting depth", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("deep", {
      user: {
        name: "Jane",
        password: "hunter2",
        profile: {
          api_key: "synthetic-key-1234567890",
          card: { number: "4111111111111111", cvc: "123", expiry: "12/30" },
        },
      },
      meta: { session: "sess-secret-xyz" },
    });
    const line = entries[0] as LogEntry;
    expect(isRedacted(line.user.password)).toBe(true);
    expect(isRedacted(line.user.profile.api_key)).toBe(true);
    expect(isRedacted(line.user.profile.card.number)).toBe(true);
    expect(isRedacted(line.user.profile.card.cvc)).toBe(true);
    expect(isRedacted(line.meta.session)).toBe(true);
    // non-sensitive nested value preserved.
    expect(line.user.name).toBe("Jane");
    expect(line.user.profile.card.expiry).toBe("12/30");
  });
});

describe("API-3 Batch 1 logger — 6. Authorization-header + cookie redaction", () => {
  it("redacts top-level authorization + cookie", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("req", {
      authorization: "Bearer synthetic.jwt.token.value",
      cookie: "sb-token=synthetic-session-value",
    });
    expect(isRedacted((entries[0] as LogEntry).authorization)).toBe(true);
    expect(isRedacted((entries[0] as LogEntry).cookie)).toBe(true);
  });

  it("redacts nested headers.authorization + headers.cookie", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("req", {
      headers: {
        authorization: "Bearer synthetic.jwt.token",
        cookie: "sb=synthetic",
        "content-type": "application/json",
      },
    });
    const h = (entries[0] as LogEntry).headers as Record<string, unknown>;
    expect(isRedacted(h.authorization)).toBe(true);
    expect(isRedacted(h.cookie)).toBe(true);
    expect(h["content-type"]).toBe("application/json");
  });
});

describe("API-3 Batch 1 logger — 7. Password / token / service-role key redaction", () => {
  it("redacts password + accessToken + refreshToken", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("auth", {
      password: "synthetic-pw-123",
      accessToken: "synthetic-access-token",
      refreshToken: "synthetic-refresh-token",
    });
    expect(isRedacted((entries[0] as LogEntry).password)).toBe(true);
    expect(isRedacted((entries[0] as LogEntry).accessToken)).toBe(true);
    expect(isRedacted((entries[0] as LogEntry).refreshToken)).toBe(true);
  });

  it("redacts Supabase service-role key fields", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("config", {
      serviceRoleKey: "synthetic-sb-service-role-key-value",
      SUPABASE_SERVICE_ROLE_KEY: "synthetic-sb-service-role-key-value",
    });
    expect(isRedacted((entries[0] as LogEntry).serviceRoleKey)).toBe(true);
    expect(isRedacted((entries[0] as LogEntry).SUPABASE_SERVICE_ROLE_KEY)).toBe(true);
  });

  it("redacts Paystack secret fields", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("pay", {
      paystackSecretKey: "synthetic-sk_live_xxxxxxxxxxxxxxxx",
      PAYSTACK_SECRET_KEY: "synthetic-sk_live_xxxxxxxxxxxxxxxx",
    });
    expect(isRedacted((entries[0] as LogEntry).paystackSecretKey)).toBe(true);
    expect(isRedacted((entries[0] as LogEntry).PAYSTACK_SECRET_KEY)).toBe(true);
  });

  it("redacts api_key + api_secret + private_key", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("creds", {
      api_key: "synthetic-api-key",
      api_secret: "synthetic-api-secret",
      private_key: "synthetic-private-key",
    });
    expect(isRedacted((entries[0] as LogEntry).api_key)).toBe(true);
    expect(isRedacted((entries[0] as LogEntry).api_secret)).toBe(true);
    expect(isRedacted((entries[0] as LogEntry).private_key)).toBe(true);
  });
});

describe("API-3 Batch 1 logger — 8. KYC + payment sensitive data protection", () => {
  it("redacts KYC identity-document fields + signed URLs", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("kyc", {
      idDocument: "synthetic-id-front-data",
      documentFront: "synthetic-front",
      documentBack: "synthetic-back",
      selfie: "synthetic-selfie-data",
      idNumber: "synthetic-id-12345678",
      bvn: "synthetic-bvn",
      nin: "synthetic-nin",
      signedUrl: "https://storage.example/private/synthetic-signed-url",
    });
    const line = entries[0] as LogEntry;
    expect(isRedacted(line.idDocument)).toBe(true);
    expect(isRedacted(line.documentFront)).toBe(true);
    expect(isRedacted(line.documentBack)).toBe(true);
    expect(isRedacted(line.selfie)).toBe(true);
    expect(isRedacted(line.idNumber)).toBe(true);
    expect(isRedacted(line.bvn)).toBe(true);
    expect(isRedacted(line.nin)).toBe(true);
    expect(isRedacted(line.signedUrl)).toBe(true);
  });

  it("redacts nested documents[].url + documents[].signedUrl", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("kyc docs", {
      documents: [
        { type: "passport", url: "https://private/synthetic-url-1", signedUrl: "https://private/synthetic-signed-1" },
        { type: "utility", url: "https://private/synthetic-url-2", signedUrl: "https://private/synthetic-signed-2" },
      ],
    });
    const docs = (entries[0] as LogEntry).documents as Array<Record<string, unknown>>;
    expect(isRedacted(docs[0]!.url)).toBe(true);
    expect(isRedacted(docs[0]!.signedUrl)).toBe(true);
    expect(isRedacted(docs[1]!.url)).toBe(true);
    expect(isRedacted(docs[1]!.signedUrl)).toBe(true);
    // non-sensitive type preserved.
    expect(docs[0]!.type).toBe("passport");
  });

  it("redacts payment card number + CVC + PAN", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("payment", {
      cardNumber: "4111111111111111",
      cvc: "123",
      pan: "4111111111111111",
    });
    const line = entries[0] as LogEntry;
    expect(isRedacted(line.cardNumber)).toBe(true);
    expect(isRedacted(line.cvc)).toBe(true);
    expect(isRedacted(line.pan)).toBe(true);
  });
});

describe("API-3 Batch 1 logger — 9. No duplicate exception logging", () => {
  beforeEach(() => {
    setLogDestination(null);
  });
  afterEach(() => {
    setLogDestination(null);
  });

  it("withErrorHandling logs an unexpected exception exactly ONCE", async () => {
    // Capture sink on the singleton (which withErrorHandling uses).
    const captured: Record<string, unknown>[] = [];
    setLogDestination({
      write(chunk: string): boolean {
        const line = String(chunk).trim();
        if (line) captured.push(JSON.parse(line));
        return true;
      },
    } as unknown as NodeJS.WritableStream);

    const { withErrorHandling } = await import("@/lib/api/response");
    const res = await withErrorHandling(async () => {
      throw new Error("unexpected internal failure");
    });
    // Client gets the stable generic envelope.
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).toBe("Internal server error");
    // Exactly ONE error-level log line was emitted.
    const errorLines = captured.filter((e) => e.msg === "Unhandled server error");
    expect(errorLines).toHaveLength(1);
    // The log's correlationId matches the client response's correlationId.
    expect(errorLines[0]).toHaveProperty("correlationId", body.error.correlationId);
  });

  it("withErrorHandling does NOT log expected AuthErrors (401/403/404)", async () => {
    const captured: Record<string, unknown>[] = [];
    setLogDestination({
      write(chunk: string): boolean {
        const line = String(chunk).trim();
        if (line) captured.push(JSON.parse(line));
        return true;
      },
    } as unknown as NodeJS.WritableStream);

    const { withErrorHandling } = await import("@/lib/api/response");
    const authErr = Object.assign(new Error("not authenticated"), { status: 401 });
    await withErrorHandling(async () => {
      throw authErr;
    });
    // No error-level "Unhandled server error" line for an expected auth failure.
    expect(captured.filter((e) => e.msg === "Unhandled server error")).toHaveLength(0);
  });

  it("withErrorHandling does NOT log ZodError-like validation failures", async () => {
    const captured: Record<string, unknown>[] = [];
    setLogDestination({
      write(chunk: string): boolean {
        const line = String(chunk).trim();
        if (line) captured.push(JSON.parse(line));
        return true;
      },
    } as unknown as NodeJS.WritableStream);

    const { withErrorHandling } = await import("@/lib/api/response");
    await withErrorHandling(async () => {
      throw { issues: [{ message: "invalid", path: ["x"] }] };
    });
    expect(captured.filter((e) => e.msg === "Unhandled server error")).toHaveLength(0);
  });
});

describe("API-3 Batch 1 logger — 10. Compatibility with withErrorHandling + apiHandler", () => {
  it("withErrorHandling accepts an optional correlationId binding", async () => {
    const captured: Record<string, unknown>[] = [];
    setLogDestination({
      write(chunk: string): boolean {
        const line = String(chunk).trim();
        if (line) captured.push(JSON.parse(line));
        return true;
      },
    } as unknown as NodeJS.WritableStream);

    const { withErrorHandling } = await import("@/lib/api/response");
    const res = await withErrorHandling(
      async () => {
        throw new Error("boom");
      },
      { correlationId: "shared-cid-999" },
    );
    const body = await res.json();
    // Response + log share the SAME correlationId.
    expect(body.error.correlationId).toBe("shared-cid-999");
    const errorLines = captured.filter((e) => e.msg === "Unhandled server error");
    expect(errorLines[0]).toHaveProperty("correlationId", "shared-cid-999");
    setLogDestination(null);
  });

  it("apiHandler threads its per-request correlationId into the error response", async () => {
    // apiHandler's dependencies (rate-limit, auth, supabase, client-ip) are
    // mocked at the top of this file (hoisted vi.mock). Reset the auth mock
    // so requireAuth resolves with a profile.
    const auth = await import("@/lib/auth/authorization");
    (auth.requireAuth as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: "u1", email: "t@t.test" },
      profileId: "p1",
    });

    const { apiHandler } = await import("@/lib/api/handler");
    const handler = apiHandler({ auth: "required" }, async () => {
      throw new Error("handler failure");
    });
    const res = await handler(new Request("http://localhost/api/v1/x"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error.code).toBe("internal_error");
    expect(body.error.correlationId).toMatch(/^[\da-f-]{36}$/i);
  });
});

describe("API-3 Batch 1 logger — 11. Client-facing error contracts unchanged", () => {
  it("withErrorHandling returns the same envelope shape as before logging", async () => {
    setLogDestination(null); // use real (silent in test) so we test the pure contract
    const { withErrorHandling } = await import("@/lib/api/response");
    const res = await withErrorHandling(async () => {
      throw Object.assign(new Error("forbidden"), { status: 403 });
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    // Envelope: { error: { code, message, correlationId } } — unchanged.
    expect(body).toHaveProperty("error.code", "unauthorized");
    expect(body).toHaveProperty("error.message", "forbidden");
    expect(body).toHaveProperty("error.correlationId");
    expect(typeof body.error.correlationId).toBe("string");
  });

  it("success responses still use the { data } / { data, meta } contract", async () => {
    const { ok } = await import("@/lib/api/response");
    const res = ok({ id: 1 }, { pagination: { page: 1, perPage: 20, total: 1 } });
    const body = await res.json();
    expect(body).toEqual({
      data: { id: 1 },
      meta: { pagination: { page: 1, perPage: 20, total: 1 } },
    });
  });
});

describe("API-3 Batch 1 logger — 12. No logger dependency leaks into browser bundles", () => {
  it("the logger module imports `server-only` (server-only gate)", () => {
    // Reading the source is the cheapest deterministic check: the module's
    // first executable import is `server-only`, which Next enforces by
    // throwing at build time if any client bundle imports it.
    const srcPath = path.resolve(__dirname, "../../../lib/api/logger.ts");
    const src = fs.readFileSync(srcPath, "utf8");
    expect(src).toMatch(/import\s+["']server-only["']/);
  });

  it("the logger module does not export anything usable from a client component", async () => {
    // The public surface is logger construction + the typed interface. None of
    // these are side-effectful on import (the root logger is lazy). A client
    // component CANNOT import this module at all because of `server-only`.
    // This test asserts the exported names are the expected server-only API.
    const exports = [
      "getRootLogger",
      "createRequestLogger",
      "setLogDestination",
      "createCapturedLogger",
    ];
    const mod = await import("@/lib/api/logger");
    for (const name of exports) {
      expect(typeof (mod as Record<string, unknown>)[name]).toBe("function");
    }
  });
});
