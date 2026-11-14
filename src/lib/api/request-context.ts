/**
 * Request context helper — extracts user_agent and generates a per-request
 * correlation_id for audit logging.
 *
 * Phase 9 remediation: the audit_logs table has user_agent and
 * correlation_id columns that were never populated. This helper lets
 * API routes pass these values to SECURITY DEFINER RPCs that accept
 * p_user_agent and p_correlation_id parameters.
 *
 * Server-only. Never import from a client component.
 */
import "server-only";
import { randomUUID } from "node:crypto";

export interface RequestContext {
  user_agent: string;
  correlation_id: string;
}

/**
 * Extract the user_agent header from a Request and generate a fresh
 * correlation_id (UUID v4). The correlation_id is unique per call —
 * callers that want to reuse the same id across multiple RPC calls
 * within one request should capture the return value and pass it
 * manually to subsequent RPC calls.
 *
 * If the request is null (e.g. GET routes with no body), a default
 * user_agent of "server" is used.
 */
export function getRequestContext(request: Request | null): RequestContext {
  const user_agent = request?.headers.get("user-agent") ?? "server";
  const correlation_id = randomUUID();
  return { user_agent, correlation_id };
}
