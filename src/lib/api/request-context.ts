/**
 * Request context helper — extracts user_agent and resolves the per-request
 * correlation_id for audit logging.
 *
 * Phase 9 remediation: the audit_logs table has user_agent and
 * correlation_id columns that were never populated. This helper lets
 * API routes pass these values to SECURITY DEFINER RPCs that accept
 * p_user_agent and p_correlation_id parameters.
 *
 * The correlation_id is resolved from the `x-correlation-id` request header
 * (already stamped onto the request by the proxy/`apiHandler` — see
 * `src/proxy.ts` and `src/lib/api/handler.ts`) so the audit-DB row links to
 * the same id emitted on the HTTP response and in structured logs. If the
 * header is absent or invalid, a fresh UUID v4 is generated so the contract
 * (always returns a non-empty correlation_id) is preserved.
 *
 * Server-only. Never import from a client component.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { readCorrelationId } from "@/lib/api/correlation";

export interface RequestContext {
  user_agent: string;
  correlation_id: string;
}

/**
 * Extract the user_agent header from a Request and resolve the correlation_id
 * from the `x-correlation-id` header (falling back to a fresh UUID v4 when the
 * header is absent or invalid). The correlation_id is unique per request —
 * callers that want to reuse the same id across multiple RPC calls within one
 * request should capture the return value and pass it manually to subsequent
 * RPC calls.
 *
 * If the request is null (e.g. GET routes with no body), a default
 * user_agent of "server" is used and a fresh correlation_id is generated.
 */
export function getRequestContext(request: Request | null): RequestContext {
  const user_agent = request?.headers.get("user-agent") ?? "server";
  const correlation_id = request
    ? readCorrelationId(request.headers)
    : randomUUID();
  return { user_agent, correlation_id };
}
