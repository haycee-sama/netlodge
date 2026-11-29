import { NextResponse } from "next/server";
/**
 * NetLodge API — Distributed rate limiting (Upstash Redis).
 * ===========================================================================
 * Uses @upstash/ratelimit with @upstash/redis (REST API — no persistent
 * connection, works in serverless/edge). Distributed across all instances.
 *
 * Three limiter tiers:
 *   - mutation:        10 requests / minute per (profileId, endpoint) — fail-closed.
 *   - read:            60 requests / minute per (profileId, endpoint) — fail-open.
 *   - expensive_read:  10 requests / minute per (profileId, endpoint) — fail-open.
 *   - public_read:    120 requests / minute per (ip, endpoint) — fail-open.
 *
 * Fail-closed (mutations): if Redis is unreachable, the request is DENIED
 * (503). This prevents a Redis outage from disabling rate limiting on
 * sensitive mutations. Documented as the secure default.
 *
 * Fail-open (reads + expensive reads + public reads): if Redis is unreachable,
 * the request is ALLOWED. Reads are less sensitive; denying all reads during a
 * Redis outage would take the API down. The expensive_read tier (API-1C Batch
 * 3) applies the same 10/min ceiling as mutations to compute-heavy
 * aggregate/dashboard routes, but stays fail-open because these are read-only —
 * a Redis outage must not take admin dashboards offline. The public_read tier
 * (API-1C Batch 3) raises the ceiling to 120/min for genuinely cheap public
 * catalog reads (e.g. /public/pricing) where 60/min was an over-restrictive
 * simplification; it is IP-keyed since these routes are anonymous. This
 * trade-off is documented in docs/rebuild/10-remaining-risks.md.
 *
 * Env vars required:
 *   UPSTASH_REDIS_REST_URL  — Upstash Redis REST endpoint
 *   UPSTASH_REDIS_REST_TOKEN — Upstash Redis REST token
 *
 * Never commit credentials. The .env.local (gitignored) holds TEST values.
 */
import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export type LimitTier = "mutation" | "read" | "expensive_read" | "public_read";

let _mutationLimiter: Ratelimit | null = null;
let _readLimiter: Ratelimit | null = null;
let _expensiveReadLimiter: Ratelimit | null = null;
let _publicReadLimiter: Ratelimit | null = null;
let _redis: Redis | null = null;

function getRedis(): Redis | null {
  if (_redis) return _redis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  _redis = new Redis({ url, token });
  return _redis;
}

function getMutationLimiter(): Ratelimit | null {
  if (_mutationLimiter) return _mutationLimiter;
  const redis = getRedis();
  if (!redis) return null;
  _mutationLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "1 m"),
    prefix: "netlodge:mutation",
    analytics: false,
  });
  return _mutationLimiter;
}

function getReadLimiter(): Ratelimit | null {
  if (_readLimiter) return _readLimiter;
  const redis = getRedis();
  if (!redis) return null;
  _readLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, "1 m"),
    prefix: "netlodge:read",
    analytics: false,
  });
  return _readLimiter;
}

/**
 * API-1C Batch 3 — expensive-read limiter.
 *
 * Separate Redis prefix (netlodge:expensive_read) so the 10/min ceiling is
 * tracked independently per (profileId, endpoint) from the standard read
 * bucket. An admin hitting an aggregate dashboard 10 times in a minute still
 * has their full 60/min standard-read budget for ordinary list/detail routes.
 *
 * Fail-open (like read): a Redis outage must not take admin dashboards offline.
 * The 10/min ceiling matches the mutation tier's tightness, protecting
 * compute/DB-cost abuse on multi-table aggregate queries.
 */
function getExpensiveReadLimiter(): Ratelimit | null {
  if (_expensiveReadLimiter) return _expensiveReadLimiter;
  const redis = getRedis();
  if (!redis) return null;
  _expensiveReadLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "1 m"),
    prefix: "netlodge:expensive_read",
    analytics: false,
  });
  return _expensiveReadLimiter;
}

/**
 * API-1C Batch 3 — public-read limiter (120/min, fail-open).
 *
 * For genuinely cheap public catalog reads (e.g. /public/pricing) where the
 * Batch 1 uniform 60/min ceiling was an over-restrictive simplification. The
 * assessment (§3.2) proposed 120/min for pricing; FAQ and other public routes
 * remain on the standard 60/min `read` tier (reviewed separately — no business
 * reason to raise limits indiscriminately).
 *
 * Separate Redis prefix (netlodge:public_read) so the 120/min budget is tracked
 * independently from the authenticated read bucket. Keys are IP-scoped by the
 * caller (anonymous routes have no profileId). Fail-open: a Redis outage must
 * not take public catalog routes offline.
 */
function getPublicReadLimiter(): Ratelimit | null {
  if (_publicReadLimiter) return _publicReadLimiter;
  const redis = getRedis();
  if (!redis) return null;
  _publicReadLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(120, "1 m"),
    prefix: "netlodge:public_read",
    analytics: false,
  });
  return _publicReadLimiter;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number; // epoch ms
}

/**
 * Check a rate limit. Returns null if allowed, or a Response (429/503) if
 * denied or if the backend is unavailable (fail-closed for mutations).
 *
 * @param key — rate-limit key (e.g. `profileId:endpoint`, or `ip:...:endpoint`
 *             for anonymous public routes)
 * @param tier — "mutation" (fail-closed), "read" (fail-open, 60/min),
 *               "expensive_read" (fail-open, 10/min — API-1C Batch 3), or
 *               "public_read" (fail-open, 120/min — API-1C Batch 3)
 */
export async function enforceRateLimit(
  key: string,
  tier: LimitTier = "read",
): Promise<NextResponse | null> {
  const limiter =
    tier === "mutation"
      ? getMutationLimiter()
      : tier === "expensive_read"
        ? getExpensiveReadLimiter()
        : tier === "public_read"
          ? getPublicReadLimiter()
          : getReadLimiter();

  // Backend not configured/unavailable
  if (!limiter) {
    if (tier === "mutation") {
      // Fail-closed: deny mutations when Redis is unavailable.
      return NextResponse.json(
        { error: { code: "rate_limited", message: "Service temporarily unavailable" } },
        { status: 503 },
      );
    }
    // Fail-open for reads, expensive reads, and public reads: allow when Redis
    // is unavailable.
    return null;
  }

  try {
    const { success, remaining, reset } = await limiter.limit(key);
    if (!success) {
      const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      return NextResponse.json(
        { error: { code: "rate_limited", message: "Too many requests", retryAfter } },
        { status: 429, headers: { "retry-after": String(retryAfter) } },
      );
    }
    return null;
  } catch {
    // Redis error during check
    if (tier === "mutation") {
      return NextResponse.json(
        { error: { code: "rate_limited", message: "Service temporarily unavailable" } },
        { status: 503 },
      );
    }
    // Fail-open for reads, expensive reads, and public reads
    return null;
  }
}
