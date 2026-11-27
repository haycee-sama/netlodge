/**
 * Response + error assertion helpers for Vitest API tests.
 * ===========================================================================
 * Helpers to parse Next.js Response bodies and assert on the NetLodge API
 * response contract: { data } for success, { error: { code, message,
 * correlationId, details? } } for errors.
 */
import { expect } from "vitest";

export interface ApiSuccessBody<T = unknown> {
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    correlationId?: string;
    details?: unknown;
  };
}

/** Parse a Response as JSON, returning the body and status. */
export async function parseResponse(res: Response): Promise<{
  status: number;
  body: unknown;
  headers: Headers;
}> {
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

/** Assert the response is a success with the expected status (default 200). */
export async function assertOk(res: Response, expectedStatus = 200) {
  const { status, body } = await parseResponse(res);
  expect(status, `expected success status ${expectedStatus}, got ${status}: ${JSON.stringify(body)}`).toBe(expectedStatus);
  expect(body, "success body must have a `data` field").toHaveProperty("data");
  return body as ApiSuccessBody;
}

/** Assert the response is a 201 Created with a `data` field. */
export async function assertCreated(res: Response) {
  return assertOk(res, 201);
}

/** Assert the response is a 204 No Content with empty body. */
export async function assertNoContent(res: Response) {
  const { status, body } = await parseResponse(res);
  expect(status).toBe(204);
  expect(body).toBe("");
}

/**
 * Assert the response is an error with the expected code + status.
 * NetLodge error contract: { error: { code, message, correlationId? } }
 */
export async function assertError(
  res: Response,
  expectedCode: string,
  expectedStatus?: number,
) {
  const { status, body } = await parseResponse(res);
  expect(body, "error body must have an `error` field").toHaveProperty("error");
  const err = (body as ApiErrorBody).error;
  expect(err.code, `expected error code ${expectedCode}, got ${err.code}`).toBe(expectedCode);
  if (expectedStatus !== undefined) {
    expect(status, `expected status ${expectedStatus} for code ${expectedCode}, got ${status}`).toBe(expectedStatus);
  }
  return { status, error: err, body: body as ApiErrorBody };
}

/** Assert a 401 unauthenticated response. */
export async function assertUnauthenticated(res: Response) {
  return assertError(res, "unauthenticated", 401);
}

/** Assert a 403 unauthorized response. */
export async function assertUnauthorized(res: Response) {
  return assertError(res, "unauthorized", 403);
}

/** Assert a 403 missing-permission response. */
export async function assertMissingPermission(res: Response) {
  return assertError(res, "missing_permission", 403);
}

/** Assert a 403 no-active-assignment response. */
export async function assertNoActiveAssignment(res: Response) {
  return assertError(res, "no_active_assignment", 403);
}

/** Assert a 403 account-suspended response. */
export async function assertAccountSuspended(res: Response) {
  return assertError(res, "account_suspended", 403);
}

/**
 * Assert a 404 not-found response with concealment: the message must be the
 * generic "Resource not available" (never leaks existence / ownership).
 */
export async function assertNotFoundConcealed(res: Response) {
  const { status, error } = await assertError(res, "not_found", 404);
  expect(
    error.message,
    "404 must conceal resource existence — message must be generic",
  ).toBe("Resource not available");
  return { status, error };
}

/** Assert a 400 validation-failed response. */
export async function assertValidationFailed(res: Response) {
  return assertError(res, "validation_failed", 400);
}

/** Assert a 429 rate-limited response, optionally with Retry-After header. */
export async function assertRateLimited(res: Response) {
  const { status, error, body } = await assertError(res, "rate_limited", 429);
  return { status, error, body };
}

/** Assert the response carries a correlationId (UUID-shaped). */
export function assertHasCorrelationId(error: ApiErrorBody["error"]) {
  expect(error.correlationId, "error must carry a correlationId").toBeDefined();
  expect(error.correlationId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
}
