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

function publicMessageFor(code: ApiErrorCode): string {
  switch (code) {
    case API_ERROR_CODES.INVALID_REQUEST:
    case API_ERROR_CODES.INVALID_UUID:
    case API_ERROR_CODES.VALIDATION_FAILED:
      return "Please check your request and try again.";
    case API_ERROR_CODES.UNAUTHENTICATED:
      return "Your session could not be verified. Please sign in again.";
    case API_ERROR_CODES.ACCOUNT_NOT_PROVISIONED:
      return "Your account is not ready yet. Please contact support.";
    case API_ERROR_CODES.UNAUTHORIZED:
    case API_ERROR_CODES.MISSING_PERMISSION:
    case API_ERROR_CODES.NO_ACTIVE_ASSIGNMENT:
      return "You do not have access to this information.";
    case API_ERROR_CODES.ACCOUNT_SUSPENDED:
    case API_ERROR_CODES.ACCOUNT_DEACTIVATED:
    case API_ERROR_CODES.ACCOUNT_BANNED:
      return "This account cannot perform this action. Please contact support.";
    case API_ERROR_CODES.EMAIL_NOT_VERIFIED:
      return "Please verify your email address before continuing.";
    case API_ERROR_CODES.STUDENT_VERIFICATION_REQUIRED:
      return "Complete your student verification before continuing.";
    case API_ERROR_CODES.LANDLORD_VERIFICATION_REQUIRED:
      return "Complete your identity verification before listing a property.";
    case API_ERROR_CODES.NOT_FOUND:
      return "Resource not available";
    case API_ERROR_CODES.CONFLICT:
      return "This request conflicts with the current state. Refresh and try again.";
    case API_ERROR_CODES.DUPLICATE:
      return "This item already exists.";
    case API_ERROR_CODES.UNPROCESSABLE:
      return "We could not process that request. Check the information and try again.";
    case API_ERROR_CODES.RATE_LIMITED:
      return "Too many requests. Please wait and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}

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
  _message: string,
  opts?: { details?: unknown; correlationId?: string; status?: number },
) {
  const cid = opts?.correlationId ?? correlationId();
  const status = opts?.status ?? statusFor(code);
  const body: ApiErrorBody = {
    error: {
      code,
      // For 404, keep the message generic to avoid leaking existence.
      // Never reflect caller-supplied messages or details. They may contain
      // SQL errors, schema names, constraint names, user input or PII.
      message: publicMessageFor(code),
      correlationId: cid,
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
      if (status === 403) {
        // Do not log permission codes or request-derived authorization details.
        console.warn("[api] authorization denied", { correlationId: correlationId() });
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
      // Zod issues can contain rejected input values and internal field paths.
      // Keep only a generic public validation response.
      return fail(API_ERROR_CODES.VALIDATION_FAILED, "Validation failed");
    }
    const id = correlationId();
    // Preserve the public error contract while recording enough server-side
    // context to diagnose unexpected Preview/Production 500s. Never return
    // exception messages or stack traces to the client.
    // Exception messages and stacks can contain SQL, schema names, request
    // values, tokens or provider responses. Log only non-sensitive metadata.
    console.error("[api] unhandled route error", {
      correlationId: id,
      errorType: err instanceof Error ? err.name : typeof err,
    });
    return fail(API_ERROR_CODES.INTERNAL, "Internal server error", { correlationId: id });
  }
}
