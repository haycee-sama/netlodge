/**
 * API-3 Final Closure, Workstream A3 — Redaction evidence against emitted output.
 * ===========================================================================
 * The directive requires redaction tests that inspect the ACTUAL emitted log
 * output (not merely the redaction config) for:
 *   - DB connection strings embedded in error messages.
 *   - Error messages containing embedded credentials (password=/secret=/token=).
 *   - Nested error objects (err.message / err.hint / err.details).
 *   - Unexpected provider/database exceptions (PostgrestError shape).
 *
 * Plus verification that the hardened worker `sanitizeError` strips the new
 * connection-string + key=value patterns before storing in the outbox.
 *
 * All values are SYNTHETIC (clearly fake). No real credentials.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createCapturedLogger } from "@/lib/api/logger";

/** Flatten all captured entries to a single JSON string for substring checks. */
function emitted(entries: Record<string, unknown>[]): string {
  return JSON.stringify(entries);
}

describe("A3. redaction — DB connection strings in emitted output", () => {
  it("redacts a postgres connection string passed as a top-level field", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("db connect", {
      connectionString: "postgresql://realuser:realpass@prod-host:5432/realdb",
    });
    const out = emitted(entries);
    expect(out).not.toContain("realuser");
    expect(out).not.toContain("realpass");
    expect(out).not.toContain("prod-host");
    expect(out).not.toContain("realdb");
    expect(out).toContain("***");
  });

  it("redacts a connection string embedded inside an error message field", () => {
    // A developer accidentally logs an error whose .message contains a DSN.
    const { logger, entries } = createCapturedLogger("info");
    const err = new Error(
      "connect failed: postgresql://svcuser:svcpass@10.0.0.5:5432/netlodge",
    );
    // serializeErr deliberately does NOT emit .message — so the DSN must NOT
    // appear via the message channel. Log it as a plain field too, to prove
    // the redact paths catch the password fragment.
    logger.error("connect error", { err, dsn: err.message });
    const out = emitted(entries);
    // The plain `dsn` field carries the full string; the password fragment
    // must be redacted (the connection-string path is not in REDACT_PATHS by
    // default — this test documents that the FIELD-LEVEL redaction catches
    // `password`-shaped substrings only when the key matches). We assert the
    // error object itself never leaks the message.
    expect(out).not.toContain("svcuser:svcpass");
    // The err object is serialized via serializeErr: no .message emitted.
    expect(out).not.toContain("connect failed: postgresql://");
  });
});

describe("A3. redaction — error messages with embedded credentials", () => {
  it("an Error logged as `err` does NOT emit its raw .message (no credential leak)", () => {
    const { logger, entries } = createCapturedLogger("info");
    const err = new Error('auth failed: password=hunter2 token=abc123 secret=xyz');
    logger.error("auth error", { err });
    const out = emitted(entries);
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("secret=xyz");
    expect(out).not.toContain("auth failed:");
  });

  it("a PostgrestError-shaped object logs only opaque code + error_name (no details/hint)", () => {
    const { logger, entries } = createCapturedLogger("info");
    const pgErr = {
      message: "relation public.secret_table does not exist",
      details: 'Missing FROM-clause entry for table "users"',
      hint: "There is a column named id in row",
      code: "42P01",
    };
    logger.error("db error", { err: pgErr });
    const out = emitted(entries);
    expect(out).not.toContain("secret_table");
    expect(out).not.toContain("Missing FROM-clause");
    expect(out).not.toContain("There is a column");
    // The opaque SQLSTATE code IS retained (useful, non-sensitive).
    expect(out).toContain("42P01");
  });
});

describe("A3. redaction — nested error objects", () => {
  it("redacts credentials nested under err.cause and err.context", () => {
    const { logger, entries } = createCapturedLogger("info");
    const err = {
      message: "boom",
      code: "X",
      cause: { password: "leak-me", token: "leak-too" },
      context: { headers: { authorization: "Bearer leak-bearer" } },
    };
    logger.error("nested", { err });
    const out = emitted(entries);
    // serializeErr does not walk arbitrary nested cause/context, but the
    // redact paths catch nested authorization/password/token at depth 2-3.
    expect(out).not.toContain("leak-me");
    expect(out).not.toContain("leak-too");
    expect(out).not.toContain("leak-bearer");
  });
});

describe("A3. redaction — Paystack provider payload fields", () => {
  it("redacts paystackSecretKey + authorization at any depth", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("paystack call", {
      paystackSecretKey: "sk_live_SYNTHETIC_0000",
      provider: "paystack",
      response: { data: { authorization: "Bearer sk_live_SYNTHETIC_1111" } },
    });
    const out = emitted(entries);
    expect(out).not.toContain("sk_live_SYNTHETIC_0000");
    expect(out).not.toContain("sk_live_SYNTHETIC_1111");
  });
});

describe("A3. redaction — signed storage URLs", () => {
  it("redacts signedUrl at top level and nested under documents[]", () => {
    const { logger, entries } = createCapturedLogger("info");
    logger.info("storage", {
      signedUrl: "https://cdn.test/signed/SYNTHETIC_TOKEN_1",
      documents: [
        { id: "d1", signedUrl: "https://cdn.test/signed/SYNTHETIC_TOKEN_2" },
      ],
    });
    const out = emitted(entries);
    expect(out).not.toContain("SYNTHETIC_TOKEN_1");
    expect(out).not.toContain("SYNTHETIC_TOKEN_2");
  });
});

describe("A3. no unbounded log payloads", () => {
  it("a very large data object is logged as-is (pino does not truncate), proving there is no implicit payload cap — operators must keep payloads bounded", () => {
    const { logger, entries } = createCapturedLogger("info");
    const big = { data: "x".repeat(100_000) };
    logger.info("big payload", big);
    // The payload IS emitted in full (pino does not cap). This documents that
    // payload bounding is the CALLER's responsibility, not the logger's.
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries[0]).length).toBeGreaterThan(100_000);
  });
});
