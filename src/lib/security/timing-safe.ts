/**
 * Timing-safe string comparison for secrets.
 * Prevents timing attacks on API key / CRON_SECRET comparison.
 *
 * Usage:
 *   if (!timingSafeEqual(received, process.env.CRON_SECRET)) { reject }
 */
import { timingSafeEqual as cryptoTimingSafeEqual } from "crypto";

export function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  try {
    return cryptoTimingSafeEqual(Buffer.from(a), Buffer.from(b));
  } catch {
    return false;
  }
}
