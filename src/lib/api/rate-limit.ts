import { NextResponse } from "next/server";
/**
 * NetLodge API — Distributed rate limiting (Upstash Redis).
 * ===========================================================================
 * Uses @upstash/ratelimit with @upstash/redis (REST API — no persistent
 * connection, works in serverless/edge). Distributed across all instances.
 *
 * Two limiter tiers:
 *   - mutation: 10 requests / minute per (profileId, endpoint) — fail-closed.
 *   - read: 60 requests / minute per (profileId, endpoint) — fail-open.
 *
 * Fail-closed (mutations): if Redis is unreachable, the request is DENIED
 * (503). This prevents a Redis outage from disabling rate limiting on
 * sensitive mutations. Documented as the secure default.
 *
 * Fail-open (reads): if Redis is unreachable, the request is ALLOWED. Reads
 * are less sensitive; denying all reads during a Redis outage would take the
 * API down. This trade-off is documented in docs/rebuild/10-remaining-risks.md.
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

type LimitTier = "mutation" | "read";

/** Resolve a stable client IP for anonymous endpoint throttling. */
export function getClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwardedFor = request.headers.get("x-forwarded-for");
  const firstForwardedIp = forwardedFor?.split(",")[0]?.trim();
  return firstForwardedIp ? firstForwardedIp.slice(0, 64) : "unknown";
}

let _mutationLimiter: Ratelimit | null = null;
let _readLimiter: Ratelimit | null = null;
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
 * Check a rate limit. Returns null if allowed, or a Response (429/503) if
 * denied or if the backend is unavailable (fail-closed for mutations).
 *
 * @param key — rate-limit key (e.g. `profileId:endpoint`)
 * @param tier — "mutation" (fail-closed) or "read" (fail-open)
 * @param options.failClosed — opt a read endpoint into fail-closed behaviour (use for public IP throttles).
 */
export async function enforceRateLimit(
  key: string,
  tier: LimitTier = "read",
  options: { failClosed?: boolean } = {},
): Promise<NextResponse | null> {
  const failClosed = tier === "mutation" || options.failClosed === true;
  const localSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  let localSupabaseHost = "";
  try {
    localSupabaseHost = new URL(localSupabaseUrl).hostname;
  } catch {
    // An invalid or missing URL is never eligible for the local-test bypass.
  }
  const isDisposableLocalTest =
    process.env.NETLODGE_ALLOW_LOCAL_TEST_DB === "true" &&
    process.env.NODE_ENV !== "production" &&
    (localSupabaseHost === "127.0.0.1" || localSupabaseHost === "localhost");
  if (isDisposableLocalTest) return null;

  const limiter = tier === "mutation" ? getMutationLimiter() : getReadLimiter();

  // Backend not configured/unavailable
  if (!limiter) {
    if (failClosed) {
      // Fail-closed: deny mutations when Redis is unavailable.
      return NextResponse.json(
        { error: { code: "rate_limited", message: "Service temporarily unavailable" } },
        { status: 503 },
      );
    }
    // Fail-open for reads: allow when Redis is unavailable.
    return null;
  }

  try {
    const { success, reset } = await limiter.limit(key);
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
    if (failClosed) {
      return NextResponse.json(
        { error: { code: "rate_limited", message: "Service temporarily unavailable" } },
        { status: 503 },
      );
    }
    // Fail-open for reads
    return null;
  }
}
