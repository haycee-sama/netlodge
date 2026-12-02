/**
 * NetLodge — Correlation-ID lifecycle (API-3 Final Closure, Workstream A1).
 * ===========================================================================
 * Establishes ONE correlation-ID lifecycle across the entire request path:
 *
 *   incoming request → Next.js proxy → apiHandler / withErrorHandling →
 *   route handler → server-side DB audit RPC → cron / webhook / worker →
 *   response envelope + response header.
 *
 * Trust boundary
 * --------------
 * A client MAY suggest a correlation ID via the `X-Correlation-Id` request
 * header. It is accepted ONLY when it passes strict validation (UUID v4 or a
 * URL-safe token of bounded length). A client-supplied ID is NEVER trusted
 * for authorization, ownership, or rate-limiting — it is purely an
 * observability trace key. When the client supplies no valid ID (or an
 * invalid one), the server generates a cryptographically random UUID v4.
 *
 * This means:
 *   - A valid client ID is PRESERVED across proxy → handler → DB audit, so
 *     an operator can link a client report to the full server trace.
 *   - An invalid client ID is silently replaced (never echoed back), so an
 *     attacker cannot inject log-injection payloads or oversized values.
 *   - The proxy and the handler share the SAME id (the handler reads the
 *     id the proxy already stamped onto the request header), eliminating the
 *     previous "two unrelated ids" problem.
 *
 * Header name
 * -----------
 * `X-Correlation-Id` (request + response). Lowercase `x-correlation-id` on
 * the wire (HTTP headers are case-insensitive). The response ALWAYS carries
 * the resolved id so a client can correlate without parsing the JSON body.
 *
 * The existing camelCase `correlationId` JSON-envelope field (from
 * `fail()` / `apiHandler`) and the snake_case `correlation_id` audit-DB
 * column are preserved unchanged; this module is the single SOURCE of the
 * value, and the two existing keys are the two CONSUMERS.
 *
 * Server-only. Never imported from a client bundle.
 */
// NOTE: This module is intentionally RUNTIME-AGNOSTIC (no `import "server-only"`
// and no `node:` imports) because `src/proxy.ts` runs on the Next.js edge
// runtime and must import it. It uses the Web Crypto `crypto.randomUUID()`,
// which is available in both the Node.js and Edge runtimes. It must NOT gain
// any Node-only or server-only dependency.

/** Cryptographically random UUID v4 — Web Crypto (edge + node). */
function newCorrelationId(): string {
  return crypto.randomUUID();
}

/** The canonical header name (use this constant everywhere). */
export const CORRELATION_ID_HEADER = "x-correlation-id";

/** Maximum length of an accepted client-supplied correlation ID. */
const MAX_CLIENT_ID_LENGTH = 128;

/**
 * Strict UUID v4 pattern (case-insensitive, with hyphens). This is the
 * preferred shape for server-generated ids and the only shape a client id
 * is accepted in when it does not match the URL-safe-token fallback below.
 */
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * URL-safe token fallback: allows opaque trace ids from upstream proxies /
 * CDNs that use base64url or hex (e.g. Vercel's `x-vercel-id`). Bounded to
 * MAX_CLIENT_ID_LENGTH; rejects anything with whitespace, control chars,
 * or non-URL-safe characters (prevents log injection).
 */
const URLSAFE_TOKEN_RE = /^[A-Za-z0-9._~-]+$/;

/**
 * Validate a client-supplied correlation ID.
 *
 * Returns `true` ONLY when the value is a string that matches a strict UUID
 * v4 OR a bounded URL-safe token. Everything else (empty, oversized, contains
 * whitespace/newlines/quotes, contains path separators) is rejected — the
 * caller will generate a fresh server id instead. This is the single choke
 * point that prevents log injection via the header.
 */
export function isValidCorrelationId(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value.length > MAX_CLIENT_ID_LENGTH) return false;
  // Reject any whitespace/control characters outright (log-injection guard).
  if (/[\s\u0000-\u001f]/.test(value)) return false;
  return UUID_V4_RE.test(value) || URLSAFE_TOKEN_RE.test(value);
}

/**
 * Resolve the correlation ID for an incoming request.
 *
 * Order of precedence:
 *   1. A valid `X-Correlation-Id` request header (client-suggested, validated).
 *   2. A fresh cryptographically random UUID v4 (server-generated).
 *
 * This is the SINGLE function both `proxy.ts` and `apiHandler` /
 * `withErrorHandling` call, so the id is identical at every layer. The proxy
 * stamps the resolved id back onto the request header (via a cloned
 * `NextRequest`) so the downstream handler reads the same value without
 * re-generating.
 *
 * `incoming` accepts `string | null | undefined` so callers can pass a header
 * lookup directly. It never throws.
 */
export function resolveCorrelationId(incoming: unknown): string {
  return isValidCorrelationId(incoming) ? (incoming as string) : newCorrelationId();
}

/**
 * Read the correlation id from a standard `Request` / `Headers`-like object.
 * Convenience wrapper for route handlers that receive a `Request`.
 */
export function readCorrelationId(
  headers: { get(name: string): string | null } | Headers,
): string {
  const raw =
    headers instanceof Headers
      ? headers.get(CORRELATION_ID_HEADER)
      : headers.get(CORRELATION_ID_HEADER);
  return resolveCorrelationId(raw);
}

/**
 * Stamp the resolved correlation id onto a `Headers` / `NextResponse`-headers
 * object for the OUTGOING response, so a client can correlate without parsing
 * the JSON body. Idempotent.
 */
export function stampCorrelationId(
  headers: Headers,
  correlationId: string,
): void {
  headers.set(CORRELATION_ID_HEADER, correlationId);
}
