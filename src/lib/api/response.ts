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

export type { ApiErrorCode, ApiSuccessBody, ApiErrorBody } from "./errors";

function correlationId(): string {
  return randomUUID();
}

/**
 * Attach a stable request-tracing identifier to every response. The header is
 * additive: successful response bodies keep their existing shape, while error
 * responses also expose the same value in error.correlationId.
 */
function withCorrelationId(response: NextResponse, id = response.headers.get("x-correlation-id") ?? correlationId()) {
  response.headers.set("x-correlation-id", id);
  return response;
}

export function ok<T>(data: T, meta?: ApiSuccessBody<T>["meta"], init?: ResponseInit) {
  const body: ApiSuccessBody<T> = meta ? { data, meta } : { data };
  return withCorrelationId(NextResponse.json(body, { status: 200, ...init }));
}

export function created<T>(data: T, init?: ResponseInit) {
  return withCorrelationId(NextResponse.json({ data } as ApiSuccessBody<T>, { status: 201, ...init }));
}

export function noContent(init?: ResponseInit) {
  return withCorrelationId(new NextResponse(null, { status: 204, ...init }));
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
          : code === API_ERROR_CODES.MISSING_PERMISSION || code === API_ERROR_CODES.UNAUTHORIZED
            ? "You do not have access to this information."
            : message,
      correlationId: cid,
      ...(opts?.details ? { details: opts.details } : {}),
    },
  };
  return withCorrelationId(NextResponse.json(body, { status }), cid);
}

/** Wrap a handler so any thrown AuthError becomes a structured API error. */
export async function withErrorHandling(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return withCorrelationId(await fn());
  } catch (err) {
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
      // Keep authorization implementation details (including permission codes)
      // in server logs only; never return them to the caller.
      if (status === 403 && err instanceof Error) {
        console.warn("[api] authorization denied", { reason: err.message });
      }
      const publicMessage =
        status === 401 ? "Your session could not be verified. Please sign in again."
        : status === 403 ? "You do not have access to this information."
        : status === 404 ? "Resource not available"
        : status === 400 ? "The request could not be completed."
        : "Something went wrong. Please try again.";
      return fail(code, publicMessage);
    }
    // ZodError-like validation failure
    if (err && typeof err === "object" && "issues" in err) {
      return fail(API_ERROR_CODES.VALIDATION_FAILED, "Validation failed", {
        details: (err as { issues: unknown }).issues,
      });
    }
    const id = correlationId();
    // Preserve the public error contract while recording enough server-side
    // context to diagnose unexpected Preview/Production 500s. Never return
    // exception messages or stack traces to the client.
    if (err instanceof Error) {
      console.error("[api] unhandled route error", {
        correlationId: id,
        name: err.name,
        message: err.message,
        stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
      });
    } else {
      console.error("[api] unhandled route error", { correlationId: id, type: typeof err });
    }
    return fail(API_ERROR_CODES.INTERNAL, "Internal server error", { correlationId: id });
  }
}
