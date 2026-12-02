/**
 * GET /api/cron/security-drift — detect security configuration drift.
 * ===========================================================================
 * API-3 GAP-7 remediation (code-only; no migration, no RPC, no RLS/privilege
 * change). Replaced the dead `information_schema.tables` PostgREST query
 * (which never worked — PostgREST cannot query system catalogs) and the dead
 * `get_active_config_value("nonexistent")` call with a real RLS-enabled
 * check against the database catalog via the existing `pg` dependency.
 *
 * What this route now actually checks:
 *   1. RLS-enabled state of the critical tables (the original stated purpose
 *      that was previously unimplemented). A critical table with RLS disabled
 *      is a security invariant violation.
 *   2. `PAYOUTS_ENABLED` env flag (payout readiness gate).
 *   3. Notification-outbox events stuck in `processing` with an expired lease.
 *   4. Confirmed bookings without a financial-allocation row (integrity).
 *
 * Failure handling:
 *   - CRON authentication failure → 401 (unchanged convention).
 *   - If the RLS catalog check could not run (no DATABASE_URL, connection
 *     failure, query failure) the route returns HTTP 500 with a stable
 *     `check_failed` envelope and logs server-side via the structured logger.
 *     It NEVER reports `status: "completed"` when the security check did not
 *     run. The drift findings that did run are still returned, but the
 *     `check_ran: false` flag and 500 status make the failure explicit.
 *   - Any raw database error is logged server-side only; the HTTP response
 *     carries a stable, non-sensitive message — no schema internals,
 *     credentials, or query text are exposed.
 *
 * Logging:
 *   Uses the shared pino logger (`createRequestLogger`) so cron output is
 *   structured JSON in production and participates in centralized log
 *   collection. (Wiring structured logging into every cron route is tracked
 *   as separate operational work — see API-3 status doc.)
 */
import { serviceClient } from "@/lib/api/service-client";
import { createRequestLogger } from "@/lib/api/logger";
import { checkRlsDrift, describeRlsDrift } from "@/lib/api/rls-drift";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function authenticate(request: Request): boolean {
  // Length-then-equality comparison (NOT constant-time). The cron secret is
  // delivered over TLS by the Vercel cron scheduler; a timing oracle over a
  // bearer header on a TLS channel is not a practical attack vector here.
  // Constant-time comparison for all cron routes is tracked as separate
  // operational hardening work.
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header =
    request.headers.get("x-vercel-cron-auth") ||
    request.headers.get("authorization") ||
    "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token || token.length !== expected.length) return false;
  return token === expected;
}

export async function GET(request: Request) {
  if (!authenticate(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const logger = createRequestLogger({ route: "cron/security-drift" });
  const svc: any = serviceClient();
  const driftIssues: string[] = [];
  let checkRlsRan = false;
  let rlsFailureReason: string | undefined;

  // 1. RLS-enabled state of critical tables (the check GAP-7 required).
  try {
    const rlsResult = await checkRlsDrift();
    checkRlsRan = rlsResult.checkRan;
    if (!rlsResult.checkRan) {
      rlsFailureReason = rlsResult.failureReason;
      logger.error("RLS-drift catalog check could not run", {
        reason: rlsResult.failureReason,
        code: "security_drift.rls_check_failed",
      });
      driftIssues.push(
        `RLS-drift catalog check could not run (reason: ${rlsResult.failureReason}) — security state unverified`,
      );
    } else {
      const rlsDrift = describeRlsDrift(rlsResult.tables);
      driftIssues.push(...rlsDrift);
    }
  } catch (err) {
    // checkRlsDrift resolves rather than throws, but guard defensively.
    logger.error("RLS-drift checker threw unexpectedly", {
      err,
      code: "security_drift.rls_check_threw",
    });
    rlsFailureReason = "query_failed";
    driftIssues.push(
      "RLS-drift catalog check could not run (unexpected error) — security state unverified",
    );
  }

  // 2. PAYOUTS_ENABLED gate.
  if (process.env.PAYOUTS_ENABLED === "true") {
    driftIssues.push(
      "PAYOUTS_ENABLED is true — should be false until payout readiness is verified",
    );
  }

  // 3. Notification-outbox events stuck in processing with an expired lease.
  let stuckNotifications = 0;
  try {
    const { count, error } = await svc
      .from("notification_outbox")
      .select("*", { count: "exact", head: true })
      .eq("status", "processing")
      .lt("processing_lease_expires_at", new Date().toISOString());
    if (error) throw error;
    stuckNotifications = count ?? 0;
    if (stuckNotifications > 0) {
      driftIssues.push(
        `${stuckNotifications} notification outbox events stuck in processing with expired lease`,
      );
    }
  } catch (err) {
    logger.error("Stuck-notification count query failed", {
      err,
      code: "security_drift.stuck_notifications_failed",
    });
    driftIssues.push("Stuck-notification count query failed — state unverified");
  }

  // 4. Confirmed bookings without a financial-allocation row.
  let unallocatedBookings = 0;
  try {
    const { count, error } = await svc
      .from("bookings")
      .select("*", { count: "exact", head: true })
      .in("status", ["confirmed", "checked_in", "occupied"])
      .not("id", "in", "(select booking_id from booking_financial_allocations)");
    if (error) throw error;
    unallocatedBookings = count ?? 0;
    if (unallocatedBookings > 0) {
      driftIssues.push(
        `${unallocatedBookings} confirmed bookings without financial allocation`,
      );
    }
  } catch (err) {
    logger.error("Unallocated-bookings count query failed", {
      err,
      code: "security_drift.unallocated_bookings_failed",
    });
    driftIssues.push(
      "Unallocated-bookings count query failed — state unverified",
    );
  }

  // The security-critical check (RLS state) could not run. Never report
  // `status: "completed"` in that case — surface a 500 with a stable
  // `check_failed` envelope so an operator (or future monitor) cannot
  // mistake "could not check" for "no drift".
  if (!checkRlsRan) {
    return NextResponse.json(
      {
        status: "check_failed",
        check_failed_reason: rlsFailureReason,
        drift_issues: driftIssues,
        drift_count: driftIssues.length,
        payouts_enabled: process.env.PAYOUTS_ENABLED === "true",
        stuck_notifications: stuckNotifications,
        unallocated_bookings: unallocatedBookings,
        rls_check_ran: false,
      },
      { status: 500 },
    );
  }

  logger.info("security-drift check completed", {
    drift_count: driftIssues.length,
    stuck_notifications: stuckNotifications,
    unallocated_bookings: unallocatedBookings,
  });

  return NextResponse.json({
    status: "completed",
    drift_issues: driftIssues,
    drift_count: driftIssues.length,
    payouts_enabled: process.env.PAYOUTS_ENABLED === "true",
    stuck_notifications: stuckNotifications,
    unallocated_bookings: unallocatedBookings,
    rls_check_ran: true,
  });
}
