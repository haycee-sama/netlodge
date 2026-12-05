/**
 * Shared cron-secret authentication helper.
 *
 * Used by all 9 cron routes to authenticate Vercel Cron / external scheduler
 * requests. Replaces the per-route inline `authenticate()` functions that
 * used a non-constant-time `token === expected` comparison (length check
 * leaks the secret length).
 *
 * Security design (P7-F3 corrected):
 *   1. Reject a missing or empty configured secret (never authenticate by
 *      default).
 *   2. Reject a missing or empty supplied value.
 *   3. Derive a fixed-size 32-byte SHA-256 digest from BOTH the supplied
 *      value and the configured secret. Digest length is independent of
 *      the input length, so there is no length-dependent code path.
 *   4. Compare the two equal-length (32-byte) digest buffers with
 *      `crypto.timingSafeEqual`. Both digests are always 32 bytes, so the
 *      compare never short-circuits on length and runs in constant time.
 *
 * The secret, digest, or any derived material is NEVER logged, returned,
 * or echoed in any response.
 */
import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Authenticate a cron request using the CRON_SECRET environment variable.
 *
 * Accepts the secret from either:
 *   - `x-vercel-cron-auth` header (Vercel Cron's native header)
 *   - `Authorization: Bearer <token>` header (external schedulers)
 *
 * @returns `true` if the supplied token matches the configured secret,
 *          `false` otherwise (including when the secret is not configured).
 */
export function authenticateCronRequest(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  // 1. Reject missing or empty configured secret.
  if (!expected || expected.length === 0) return false;

  // 2. Extract the supplied token from the request headers.
  const header =
    request.headers.get("x-vercel-cron-auth") ||
    request.headers.get("authorization") ||
    "";
  const supplied = header.startsWith("Bearer ")
    ? header.slice("Bearer ".length)
    : header;
  // Reject missing or empty supplied value.
  if (!supplied || supplied.length === 0) return false;

  // 3. Derive fixed-length SHA-256 digests from both values.
  // Digest length (32 bytes) is independent of input length, eliminating
  // the length-dependent early exit that leaks the secret's length.
  // Wrapped in try/catch to handle any crypto errors gracefully (never throw).
  try {
    const expectedDigest = createHash("sha256").update(expected).digest();
    const suppliedDigest = createHash("sha256").update(supplied).digest();

    // 4. Constant-time comparison of equal-length digests.
    return timingSafeEqual(expectedDigest, suppliedDigest);
  } catch {
    return false;
  }
}
