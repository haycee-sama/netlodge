/**
 * GET /api/health — web-process liveness probe (API-3 Workstream B2).
 * ===========================================================================
 * A SAFE, anonymous, unauthenticated liveness probe for external monitors
 * (Vercel/uptime checks, load balancers). It answers ONE question only:
 * "is the Next.js web process alive and able to render a response?"
 *
 * Deliberately NOT a readiness or dependency-health probe:
 *   - It does NOT query the database, Redis, or any provider. A 200 here
 *     proves the web process responds; it does NOT prove the DB is reachable
 *     or that authenticated routes will succeed. The directive §B2 forbids
 *     implying the database/provider is healthy merely because the web
 *     process responds.
 *   - It discloses NO internals: no hostnames, no version strings, no config,
 *     no counts, no environment. The body is a static `{ status: "ok" }`.
 *   - It performs NO business writes and has bounded execution (no I/O).
 *
 * Authenticated dependency health (DB, Redis, Paystack) is assessed by the
 * admin-gated `/api/v1/admin/system-health` route (requires
 * `admin.system.health.read`), which is NOT anonymous and IS allowed to
 * surface aggregate counts. This public endpoint is the thin liveness layer
 * beneath it.
 *
 * The route is excluded from the proxy's `/api/v1/` defense-in-depth (it is
 * under /api/health, not /api/v1/), so it needs no session.
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  // Static liveness body. No timing, no deps, no secrets.
  return NextResponse.json(
    { status: "ok" },
    {
      status: 200,
      headers: { "cache-control": "no-store" },
    },
  );
}
