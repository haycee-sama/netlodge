/**
 * NetLodge API — Error codes and response contract.
 * ===========================================================================
 * Stable, machine-readable error codes for all API responses. Never leak
 * stack traces, internal DB details, or whether a sensitive resource belonging
 * to another user exists (return 404 for both "not found" and "not yours").
 */
export const API_ERROR_CODES = {
  INVALID_REQUEST: "invalid_request",
  INVALID_UUID: "invalid_uuid",
  VALIDATION_FAILED: "validation_failed",
  UNAUTHENTICATED: "unauthenticated",
  ACCOUNT_NOT_PROVISIONED: "account_not_provisioned",
  UNAUTHORIZED: "unauthorized",
  ACCOUNT_SUSPENDED: "account_suspended",
  ACCOUNT_DEACTIVATED: "account_deactivated",
  ACCOUNT_BANNED: "account_banned",
  EMAIL_NOT_VERIFIED: "email_not_verified",
  STUDENT_VERIFICATION_REQUIRED: "student_verification_required",
  LANDLORD_VERIFICATION_REQUIRED: "landlord_verification_required",
  MISSING_PERMISSION: "missing_permission",
  NO_ACTIVE_ASSIGNMENT: "no_active_assignment",
  NOT_FOUND: "not_found",
  CONFLICT: "conflict",
  DUPLICATE: "duplicate",
  UNPROCESSABLE: "unprocessable",
  RATE_LIMITED: "rate_limited",
  INTERNAL: "internal_error",
} as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES];

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    correlationId?: string;
    details?: unknown;
  };
}

export interface ApiSuccessBody<T> {
  data: T;
  meta?: {
    pagination?: { page: number; perPage: number; total: number; hasMore?: boolean };
    [k: string]: unknown;
  };
}

export function statusFor(code: ApiErrorCode): number {
  switch (code) {
    case "invalid_request":
    case "invalid_uuid":
    case "validation_failed":
      return 400;
    case "unauthenticated":
    case "account_not_provisioned":
      return 401;
    case "unauthorized":
    case "account_suspended":
    case "account_deactivated":
    case "account_banned":
    case "email_not_verified":
    case "student_verification_required":
    case "landlord_verification_required":
    case "missing_permission":
    case "no_active_assignment":
      return 403;
    case "not_found":
      return 404;
    case "conflict":
    case "duplicate":
      return 409;
    case "unprocessable":
      return 422;
    case "rate_limited":
      return 429;
    default:
      return 500;
  }
}
