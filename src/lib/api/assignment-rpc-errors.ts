/**
 * NetLodge API — Agent assignment RPC error mapping.
 * ===========================================================================
 * Shared by the accept/reject route handlers. Maps the PostgREST error object
 * returned by the atomic accept_assignment / reject_assignment SECURITY
 * DEFINER RPCs to stable API error responses.
 *
 * Design (docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md §14.6):
 *   - Mapping is by Postgres SQLSTATE code, NOT by fragile message regex.
 *   - 42501 (insufficient_privilege) and P0002 (undefined_object, used for
 *     "not found") both map to 404 not_found "Resource not available" —
 *     concealment: a caller who is not the assigned agent learns nothing
 *     about whether the row exists.
 *   - 55006 (object_not_in_prerequisite_state) -> 409 conflict with the
 *     current status extracted from the raise message for a precise body.
 *   - 22023 (invalid_parameter_value) -> 400 validation_failed.
 *   - Any other code -> 500 internal_error, logged server-side. Never
 *     swallowed, never a false-success.
 *
 * The route NEVER returns HTTP 200 when the RPC raised — every branch here
 * returns a non-200 response via `fail(...)`.
 */
import { fail } from "@/lib/api/response";
import { API_ERROR_CODES } from "@/lib/api/errors";
import { createRequestLogger } from "@/lib/api/logger";

/** Minimal shape of the PostgREST error object we inspect. */
export interface AssignmentRpcError {
  code: string; // SQLSTATE
  message: string;
  details?: unknown;
  hint?: unknown;
}

/** Extract the parenthetical `(status: X)` from the function's raise message. */
function extractStatusMessage(error: AssignmentRpcError): string | null {
  // The function raises: 'Assignment is not pending (status: approved)'.
  const m = /\(status:\s*([a-z_]+)\)/i.exec(error.message ?? "");
  if (!m) return null;
  const status = m[1];
  const phrase =
    status === "approved" ? "already approved"
    : status === "rejected" ? "already rejected"
    : status === "revoked" ? "no longer pending (revoked)"
    : status === "expired" ? "no longer pending (expired)"
    : "no longer pending";
  return `Assignment is ${phrase}`;
}

/**
 * Map an assignment-RPC error to a stable API response. Returns null when the
 * input is nullish (i.e. no error — caller should then return success).
 */
export function mapAssignmentRpcError(
  error: AssignmentRpcError | null | undefined,
  correlationId?: string,
): ReturnType<typeof fail> | null {
  if (!error) return null;

  // 42501 insufficient_privilege: 'Not authenticated' | 'Account not active'
  //   | 'Not your assignment'. requireAccountActive handles the first two
  //   before the RPC is called, so reaching here with 42501 means the row
  //   exists but is not this agent's -> 404 (concealment, same as not found).
  if (error.code === "42501") {
    return fail(API_ERROR_CODES.NOT_FOUND, "Resource not available", {
      correlationId,
    });
  }
  // P0002 undefined_object: the function raised 'Assignment not found' -> 404.
  if (error.code === "P0002") {
    return fail(API_ERROR_CODES.NOT_FOUND, "Resource not available", {
      correlationId,
    });
  }
  // 55006 object_not_in_prerequisite_state: wrong status -> 409 conflict.
  if (error.code === "55006") {
    return fail(
      API_ERROR_CODES.CONFLICT,
      extractStatusMessage(error) ?? "Assignment is no longer pending",
      { correlationId },
    );
  }
  // 22023 invalid_parameter_value: bad reason length -> 400.
  if (error.code === "22023") {
    return fail(API_ERROR_CODES.VALIDATION_FAILED, "Invalid request", {
      correlationId,
    });
  }

  // Anything else: log the (safe, SQLSTATE-only) detail server-side and
  // return a generic 500. Never swallow; never a false success.
  const logger = createRequestLogger({ correlationId });
  logger.error("Assignment RPC failed", {
    code: error.code, // SQLSTATE — opaque, safe (see logger.ts serializeErr)
  });
  return fail(API_ERROR_CODES.INTERNAL, "Could not complete the request", {
    correlationId,
  });
}
