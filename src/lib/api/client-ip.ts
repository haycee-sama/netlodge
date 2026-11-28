/**
 * NetLodge API — Best-effort client IP extraction.
 * ===========================================================================
 * Used to derive the rate-limit key for anonymous (public) routes, where no
 * authenticated profile id is available. Falls back to "unknown" so rate
 * limiting still functions (all anonymous traffic shares one bucket) but with
 * reduced granularity. Never throws.
 *
 * Batch 1 (API-1C): introduced so the 8 public routes can apply IP-keyed read
 * rate limits without duplicating header-parsing logic. The `apiHandler`
 * (src/lib/api/handler.ts) imports the same helper — single source of truth.
 */
import "server-only";

/**
 * Extract the calling client's IP address from request headers.
 *
 * Reads, in order: the first hop of `x-forwarded-for`, then `x-real-ip`.
 * Returns "unknown" when neither header is present (e.g. direct local calls),
 * which still allows rate limiting to function — all such callers share a
 * single bucket.
 *
 * @param request — the incoming Request (or any Headers-like object).
 * @returns a non-empty string. Never throws.
 */
export function getClientIp(request: { headers?: Headers }): string {
  const headers = request.headers ? new Headers(request.headers) : new Headers();
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}
