/**
 * NetLodge API — Response helpers.
 * ===========================================================================
 * Consistent success/error response shapes with correlation IDs. Never leaks
 * internal details on errors.
 */
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import {
  API_ERROR_CODES,
  statusFor,
  type ApiErrorCode,
  type ApiSuccessBody,
  type ApiErrorBody,
} from "./errors";
import { createRequestLogger, type LogBindings, type Logger } from "./logger";

export type { ApiErrorCode, ApiSuccessBody, ApiErrorBody } from "./errors";

function correlationId(): string {
  return randomUUID();
}

export function ok<T>(data: T, meta?: ApiSuccessBody<T>["meta"], init?: ResponseInit) {
  const body: ApiSuccessBody<T> = meta ? { data, meta } : { data };
  return NextResponse.json(body, { status: 200, ...init });
}

export function created<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ data } as ApiSuccessBody<T>, { status: 201, ...init });
}

export function noContent(init?: ResponseInit) {
  return new NextResponse(null, { status: 204, ...init });
}

export function fail(
  code: ApiErrorCode,
  message: string,
  opts?: { details?: unknown; correlationId?: string; status?: number },
) {
  const cid = opts?.correlationId ?? correlationId();
  const status = opts?.status ?? statusFor(code);
  const body: ApiErrorBody = {
    error: {
      code,
      // For 404, keep the message generic to avoid leaking existence.
      message:
        code === API_ERROR_CODES.NOT_FOUND
          ? "Resource not available"
          : message,
      correlationId: cid,
      ...(opts?.details ? { details: opts.details } : {}),
    },
  };
  return NextResponse.json(body, { status });
}

/**
 * Wrap a handler so any thrown AuthError becomes a structured API error.
 *
 * Logging policy (API-3 Batch 1):
 *   - AuthError (401/403/404/400) and ZodError (validation_failed) are
 *     EXPECTED client errors. They are NOT logged here — logging them as
 *     server failures would drown real signal in noise. (Authz denials may
 *     be logged by `apiHandler`/routes at debug level, not here.)
 *   - Only the catch-all `internal_error` branch (genuinely unexpected
 *     server-side exceptions) is logged, ONCE, at `error` level, with a
 *     correlationId that is ALSO returned to the client so an operator can
 *     link a client report to the log entry. The logged `err` goes through
 *     the logger's safe `serializeErr` (no raw message/details/hint).
 *
 * `bindings` lets the caller pass a pre-existing correlationId (e.g. from
 * `apiHandler`'s per-request id) so the log + response share one id. When
 * omitted, a fresh id is generated and used for both.
 *
 * The callback receives the per-request `logger` (bound to the correlationId
 * + Pino's ~150 redact paths + `serializeErr`). Routes should use this logger
 * instead of `console.*` so DB errors / personal / financial data are
 * redacted consistently. Existing callbacks that ignore the argument
 * (`async () => {...}`) remain valid — the logger is opt-in per route.
 */
export function withErrorHandling(
  fn: (logger: Logger) => Promise<NextResponse>,
  bindings?: LogBindings,
): Promise<NextResponse> {
  // One correlation id shared between the log entry and the client response,
  // so an operator can link them. Reuse a caller-supplied id when present.
  const cid = bindings?.correlationId ?? correlationId();
  const logger = createRequestLogger({ ...bindings, correlationId: cid });

  return fn(logger).catch((err) => {
    // AuthError from src/lib/auth/authorization.ts carries a numeric .status.
    if (err && typeof err === "object" && "status" in err && typeof err.status === "number") {
      const status = err.status as number;
      const code: ApiErrorCode =
        status === 401
          ? API_ERROR_CODES.UNAUTHENTICATED
          : status === 403
            ? API_ERROR_CODES.UNAUTHORIZED
            : status === 404
              ? API_ERROR_CODES.NOT_FOUND
              : status === 400
                ? API_ERROR_CODES.INVALID_REQUEST
                : API_ERROR_CODES.INTERNAL;
      // Expected auth error — return structured response WITHOUT logging.
      // (Only the truly-unexpected INTERNAL branch below logs.)
      return fail(code, err instanceof Error ? err.message : "Request failed", {
        correlationId: cid,
      });
    }
    // ZodError-like validation failure — expected, not logged.
    if (err && typeof err === "object" && "issues" in err) {
      return fail(API_ERROR_CODES.VALIDATION_FAILED, "Validation failed", {
        correlationId: cid,
        details: (err as { issues: unknown }).issues,
      });
    }
    // Unexpected server-side exception — log ONCE, then return the stable
    // generic error envelope. The log carries the same correlationId as the
    // response; the err object is serialized safely (no raw DB message).
    logger.error("Unhandled server error", { err, code: API_ERROR_CODES.INTERNAL });
    return fail(API_ERROR_CODES.INTERNAL, "Internal server error", { correlationId: cid });
  });
}
