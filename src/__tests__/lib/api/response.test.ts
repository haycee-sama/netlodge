/**
 * Unit tests: src/lib/api/response.ts
 * ===========================================================================
 * Covers the response contract:
 *   - ok() → 200 { data }
 *   - ok() with meta → 200 { data, meta }
 *   - created() → 201 { data }
 *   - noContent() → 204 empty
 *   - fail() → correct status + { error: { code, message, correlationId } }
 *   - fail(NOT_FOUND) → 404 with GENERIC message (existence concealment)
 *   - fail() includes a UUID correlationId on every error
 *   - withErrorHandling() maps AuthError(401/403/404/400) to structured errors
 *   - withErrorHandling() maps ZodError-like to validation_failed
 *   - withErrorHandling() maps unknown errors to internal_error (no leak)
 */
import { describe, it, expect, vi } from "vitest";

// `server-only` throws outside a server context. response.ts transitively
// imports authorization.ts (for AuthError), which imports "server-only".
// Mock it to a no-op so the modules load under Vitest (node env).
vi.mock("server-only", () => ({}));

import { ok, created, noContent, fail, withErrorHandling } from "@/lib/api/response";
import { API_ERROR_CODES } from "@/lib/api/errors";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";
import { AuthError } from "@/lib/auth/authorization";
import {
  assertOk, assertCreated, assertNoContent, assertError,
  assertNotFoundConcealed, assertHasCorrelationId,
} from "../../helpers/assertions";

describe("ok() — success response", () => {
  it("returns 200 with { data }", async () => {
    const res = ok({ id: 1, name: "test" });
    const body = await assertOk(res, 200);
    expect(body.data).toEqual({ id: 1, name: "test" });
    expect(body).not.toHaveProperty("meta");
    expect(res.headers.get("x-correlation-id")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it("returns 200 with { data, meta } when meta is provided", async () => {
    const res = ok([1, 2, 3], { page: 1, perPage: 20, total: 3 });
    const body = await assertOk(res, 200);
    expect(body.data).toEqual([1, 2, 3]);
    expect(body.meta).toEqual({ page: 1, perPage: 20, total: 3 });
    expect(res.headers.get("x-correlation-id")).toBeTruthy();
  });

  it("sets content-type application/json", async () => {
    const res = ok({ x: 1 });
    expect(res.headers.get("content-type")).toContain("application/json");
  });
});

describe("created() — 201 response", () => {
  it("returns 201 with { data }", async () => {
    const res = created({ id: "new-1" });
    const body = await assertCreated(res);
    expect(body.data).toEqual({ id: "new-1" });
    expect(res.headers.get("x-correlation-id")).toBeTruthy();
  });
});

describe("noContent() — 204 response", () => {
  it("returns 204 with empty body", async () => {
    const res = noContent();
    await assertNoContent(res);
    expect(res.headers.get("x-correlation-id")).toBeTruthy();
  });
});

describe("fail() — error response contract", () => {
  it("returns the correct HTTP status for each code", async () => {
    const cases: Array<[keyof typeof API_ERROR_CODES, number]> = [
      ["VALIDATION_FAILED", 400],
      ["UNAUTHENTICATED", 401],
      ["UNAUTHORIZED", 403],
      ["NOT_FOUND", 404],
      ["CONFLICT", 409],
      ["RATE_LIMITED", 429],
    ];
    for (const [codeKey, status] of cases) {
      const res = fail(API_ERROR_CODES[codeKey], "msg");
      expect(res.status, `${codeKey} should be ${status}`).toBe(status);
    }
  });

  it("includes a UUID correlationId on every error", async () => {
    const res = fail(API_ERROR_CODES.INTERNAL, "boom");
    const { body } = await (await import("../../helpers/assertions")).parseResponse(res);
    assertHasCorrelationId((body as import("../../helpers/assertions").ApiErrorBody).error);
    expect(res.headers.get("x-correlation-id")).toBe(
      (body as import("../../helpers/assertions").ApiErrorBody).error.correlationId,
    );
  });

  it("never reflects caller messages or validation details", async () => {
    const secret = "public.private_customer_table access_token=super-secret";
    const res = fail(API_ERROR_CODES.VALIDATION_FAILED, secret, {
      details: { field: "private_customer_table.email", input: "person@example.com", message: secret },
    });
    const text = await res.text();
    const body = JSON.parse(text);
    expect(text).not.toContain("private_customer_table");
    expect(text).not.toContain("super-secret");
    expect(text).not.toContain("person@example.com");
    expect(body.error.message).toBe("Please check your request and try again.");
    expect(body.error).not.toHaveProperty("details");
  });

  it("allows a custom correlationId override", async () => {
    const custom = "11111111-1111-1111-1111-111111111111";
    const res = fail(API_ERROR_CODES.INTERNAL, "x", { correlationId: custom });
    const text = await res.text();
    expect(JSON.parse(text).error.correlationId).toBe(custom);
  });

  it("allows a custom status override", async () => {
    const res = fail(API_ERROR_CODES.CONFLICT, "x", { status: 422 });
    expect(res.status).toBe(422);
  });
});

describe("fail(NOT_FOUND) — existence concealment", () => {
  it("returns 404 with a GENERIC message (never leaks the real reason)", async () => {
    // Even when the caller passes a descriptive message, fail() must
    // override it for NOT_FOUND to avoid leaking resource existence.
    const res = fail(API_ERROR_CODES.NOT_FOUND, "booking 12345 belongs to another student");
    const { error } = await assertNotFoundConcealed(res);
    expect(error.message).toBe("Resource not available");
  });

  it("does not expose internal permission codes in authorization errors", async () => {
    const res = fail(API_ERROR_CODES.MISSING_PERMISSION, "Missing permission: admin.users.manage");
    const { error } = await assertError(res, "missing_permission", 403);
    expect(error.message).toBe("You do not have access to this information.");
    expect(JSON.stringify(error)).not.toContain("admin.users.manage");
  });
});

describe("withErrorHandling() — error mapping", () => {
  it("passes through a successful NextResponse unchanged", async () => {
    const success = ok({ fine: true });
    const wrapped = await withErrorHandling(async () => success);
    expect(wrapped).toBe(success);
  });

  it("maps AuthError(401) → unauthenticated 401", async () => {
    const wrapped = await withErrorHandling(async () => {
      throw new AuthError(401, "Authentication required");
    });
    await assertError(wrapped, "unauthenticated", 401);
  });

  it("maps AuthError(403) → unauthorized 403", async () => {
    const wrapped = await withErrorHandling(async () => {
      throw new AuthError(403, "Missing permission: x");
    });
    const { error } = await assertError(wrapped, "unauthorized", 403);
    expect(error.message).toBe("You do not have access to this information.");
    expect(JSON.stringify(error)).not.toContain("Missing permission: x");
  });

  it("maps AuthError(404) → not_found 404 WITH concealment", async () => {
    const wrapped = await withErrorHandling(async () => {
      throw new AuthError(404, "Resource not available");
    });
    await assertNotFoundConcealed(wrapped);
  });

  it("maps AuthError(400) → invalid_request 400", async () => {
    const wrapped = await withErrorHandling(async () => {
      throw new AuthError(400, "bad input");
    });
    await assertError(wrapped, "invalid_request", 400);
  });

  it("maps AuthError(500) → internal_error 500", async () => {
    const wrapped = await withErrorHandling(async () => {
      throw new AuthError(500, "boom");
    });
    await assertError(wrapped, "internal_error", 500);
  });

  it("maps a ZodError-like (has .issues) → validation_failed 400 without reflecting input", async () => {
    const zodLike = { issues: [{ path: ["private_table", "email"], message: "required", input: "private@example.com" }] };
    const wrapped = await withErrorHandling(async () => {
      throw zodLike;
    });
    const text = await wrapped.text();
    const body = JSON.parse(text);
    expect(wrapped.status).toBe(400);
    expect(body.error.code).toBe("validation_failed");
    expect(text).not.toContain("private_table");
    expect(text).not.toContain("private@example.com");
    expect(body.error).not.toHaveProperty("details");
  });

  it("maps an unknown error → internal_error 500 (no stack leak)", async () => {
    const wrapped = await withErrorHandling(async () => {
      throw new Error("unexpected DB failure at host=db.internal:5432");
    });
    const text = await wrapped.text();
    const body = JSON.parse(text);
    expect(wrapped.status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    // The original error message must NOT leak into the response.
    expect(text).not.toContain("db.internal");
    expect(text).not.toContain("5432");
    expect(text).not.toContain("stack");
    expect(text).not.toContain("DB failure");
    expect(text).not.toContain("db.internal");
  });

  it("preserves a correlationId on mapped errors", async () => {
    const wrapped = await withErrorHandling(async () => {
      throw new AuthError(403, "x");
    });
    const text = await wrapped.text();
    const body = JSON.parse(text);
    assertHasCorrelationId(body.error);
  });
});

describe("public error sanitization", () => {
  it("does not reflect unknown short backend messages", () => {
    const message = sanitizeMessage("Could not find table private_customer_records for user person@example.com");
    expect(message).not.toContain("private_customer_records");
    expect(message).not.toContain("person@example.com");
  });

  it("does not reflect schema and SQL details", () => {
    const message = sanitizeMessage('column "profiles.secret_token" does not exist in schema public');
    expect(message).not.toContain("profiles");
    expect(message).not.toContain("secret_token");
    expect(message).not.toContain("schema public");
  });

  it("does not reflect provider secrets", () => {
    const message = sanitizeMessage("Paystack failed with sk_test_123456789012345678901234567890");
    expect(message).not.toContain("sk_test_");
  });
});
