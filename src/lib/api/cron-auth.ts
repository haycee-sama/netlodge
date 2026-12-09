import { timingSafeEqual } from "node:crypto";

/**
 * Verify a Vercel Cron bearer token without a timing-sensitive string compare.
 * Returns false when CRON_SECRET is missing or the supplied token is invalid.
 */
export function authenticateCronRequest(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;

  const header =
    request.headers.get("x-vercel-cron-auth") ||
    request.headers.get("authorization") ||
    "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token) return false;

  const expectedBytes = Buffer.from(expected, "utf8");
  const tokenBytes = Buffer.from(token, "utf8");
  return (
    tokenBytes.length === expectedBytes.length &&
    timingSafeEqual(tokenBytes, expectedBytes)
  );
}
