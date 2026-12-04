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
 *   Uses the shared pino job logger (`createJobLogger`) so cron output is
 *   structured JSON in production, participates in centralized log
 *   collection, and carries a per-invocation correlation id (P7-F2). The
 *   correlation id is read from the incoming `x-correlation-id` header (or
 *   freshly generated) and echoed on every response path (401, 500, 200).
 *
 * Authentication:
 *   The cron secret is compared with `crypto.timingSafeEqual` (P7-F3) so the
 *   comparison leaks no per-character timing information. A missing or
 *   empty configured secret never authenticates a request.
 */
import { serviceClient } from "@/lib/api/service-client";
import { createJobLogger } from "@/lib/api/job-logger";
import {
  CORRELATION_ID_HEADER,
  resolveCorrelationId,
} from "@/lib/api/correlation";
import { checkRlsDrift, describeRlsDrift } from "@/lib/api/rls-drift";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

function authenticate(request: Request): boolean {
  // P7-F3: constant-time comparison of the cron secret. The cron secret is
  // delivered over TLS by the Vercel cron scheduler; a timing oracle is not
  // a practical attack vector here, but using a vetted constant-time compare
  // removes the theoretical risk and aligns with operational hardening.
  //
  // `timingSafeEqual` requires equal-length Buffer inputs (it throws on
  // length mismatch), so we:
  //   - reject when no secret is configured (never authenticate by default),
  //   - reject when no token was supplied,
  //   - reject when the supplied token length differs from the secret length
  //     (this length check is itself a minor timing signal, but it leaks only
  //     the secret LENGTH — not its content — and is unavoidable because
  //     `timingSafeEqual` cannot compare unequal-length buffers),
  //   - otherwise compare the two equal-length buffers in constant time.
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header =
    request.headers.get("x-vercel-cron-auth") ||
    request.headers.get("authorization") ||
    "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token || token.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  // P7-F2: resolve the correlation id ONCE per invocation, using the same
  // convention as the other cron routes (`createJobLogger(job, header)`).
  // The id is read from the incoming `x-correlation-id` header (preserving a
  // valid client-suggested id) or freshly generated. It is bound to the
  // structured logger AND echoed on every response path (including 401 and
  // 500) so an operator can always correlate a cron run to its log lines.
  const correlationId = resolveCorrelationId(
    request.headers.get(CORRELATION_ID_HEADER),
  );
  const responseHeaders = { [CORRELATION_ID_HEADER]: correlationId };

  if (!authenticate(request)) {
    return NextResponse.json(
      { error: "Unauthorized", correlationId },
      { status: 401, headers: responseHeaders },
    );
  }

  const logger = createJobLogger("cron/security-drift", correlationId);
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
        correlationId,
      },
      { status: 500, headers: responseHeaders },
    );
  }

  logger.info("security-drift check completed", {
    drift_count: driftIssues.length,
    stuck_notifications: stuckNotifications,
    unallocated_bookings: unallocatedBookings,
  });

  return NextResponse.json(
    {
      status: "completed",
      drift_issues: driftIssues,
      drift_count: driftIssues.length,
      payouts_enabled: process.env.PAYOUTS_ENABLED === "true",
      stuck_notifications: stuckNotifications,
      unallocated_bookings: unallocatedBookings,
      rls_check_ran: true,
      correlationId,
    },
    { headers: responseHeaders },
  );
}
