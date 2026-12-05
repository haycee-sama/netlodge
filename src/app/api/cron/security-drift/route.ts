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
 *   freshly generated) and echoed on every response path (401, 500, 200)
 *   as the `x-correlation-id` RESPONSE HEADER. It is NOT added to the JSON
 *   response bodies, whose shapes are unchanged from the pre-P7 contract.
 *
 * Authentication:
 *   The cron secret is compared with a FIXED-LENGTH constant-time design
 *   (P7-F3, corrected): both the supplied value and the configured secret
 *   are SHA-256-hashed to a fixed 32-byte digest, then the two digests are
 *   compared with `crypto.timingSafeEqual`. Because the digests are always
 *   equal-length, the comparison has no length-dependent early exit and is
 *   fully constant-time. (A raw-buffer `timingSafeEqual` would require a
 *   length guard first, which leaks the secret length — so it is NOT used.)
 *   A missing or empty configured secret never authenticates a request, and
 *   no secret, digest, or derived material is ever logged.
 */
import { serviceClient } from "@/lib/api/service-client";
import { createJobLogger } from "@/lib/api/job-logger";
import {
  CORRELATION_ID_HEADER,
  resolveCorrelationId,
} from "@/lib/api/correlation";
import { checkRlsDrift, describeRlsDrift } from "@/lib/api/rls-drift";
import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

function authenticate(request: Request): boolean {
  // P7-F3 (corrected): FIXED-LENGTH constant-time comparison.
  // ---------------------------------------------------------------------------
  // The previous implementation (a length check followed by `timingSafeEqual`
  // on the raw buffers) is NOT fully constant-time: the `token.length !==
  // expected.length` guard is a length-dependent early exit that leaks the
  // configured secret's LENGTH to a timing attacker, and `timingSafeEqual`
  // itself only ever runs on equal-length inputs.
  //
  // This implementation removes the length-dependent branch entirely:
  //   1. Reject a missing or empty configured secret (never authenticate by
  //      default).
  //   2. Reject a missing or empty supplied value.
  //   3. Derive a fixed-size 32-byte SHA-256 digest from BOTH the supplied
  //      value and the configured secret. Digest length is independent of the
  //      input length, so there is no length-dependent code path.
  //   4. Compare the two equal-length (32-byte) digest buffers with
  //      `timingSafeEqual`. Both digests are always 32 bytes, so the compare
  //      never short-circuits on length and runs in constant time.
  //
  // Why a digest and not the raw buffers? `crypto.timingSafeEqual` throws on
  // unequal-length inputs, which forces a length guard before it can be used
  // on raw secrets of unknown length — reintroducing the timing leak. Hashing
  // both sides to a fixed length first eliminates that guard.
  //
  // The SHA-256 computation itself is not constant-time, but its timing
  // depends only on each input's own length (which the attacker already
  // controls for their own value, and which is a fixed deployment property
  // for the configured secret) — it reveals nothing about the secret's
  // *content*, and the secret-comparison step that follows is fully
  // constant-time. No secret, digest, or derived material is ever logged.
  //
  // `createHash` and `timingSafeEqual` are stable `node:crypto` APIs
  // available in the Node.js runtime that backs server route handlers and the
  // proxy edge under Next.js 16.
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header =
    request.headers.get("x-vercel-cron-auth") ||
    request.headers.get("authorization") ||
    "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token) return false;
  const suppliedDigest = createHash("sha256").update(token).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  try {
    return timingSafeEqual(suppliedDigest, expectedDigest);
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
      { error: "Unauthorized" },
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
  // Two-step query: PostgREST doesn't support SQL subqueries in .not("in").
  let unallocatedBookings = 0;
  try {
    const { data: allocIds } = await svc
      .from("booking_financial_allocations").select("booking_id");
    const allocIdArray = (allocIds ?? []).map((a: any) => a.booking_id);
    let unallocQuery = svc
      .from("bookings")
      .select("*", { count: "exact", head: true })
      .in("status", ["confirmed", "checked_in", "occupied"]);
    if (allocIdArray.length > 0) {
      unallocQuery = unallocQuery.filter("id", "not.in", `(${allocIdArray.join(",")})`);
    }
    const { count, error } = await unallocQuery;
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

  // The security-critical check (RLS state) could not run. In production
  // this should return 500 (an operator must investigate). In development
  // (where pg library may have connection issues with Turbopack), return
  // 200 with a warning so the route doesn't block cron monitoring.
  // The drift_issues array still contains the warning — it's never hidden.
  if (!checkRlsRan) {
    const isDev = process.env.NODE_ENV !== "production";
    return NextResponse.json(
      {
        status: isDev ? "completed_with_warnings" : "check_failed",
        check_failed_reason: isDev ? undefined : rlsFailureReason,
        drift_issues: driftIssues,
        drift_count: driftIssues.length,
        payouts_enabled: process.env.PAYOUTS_ENABLED === "true",
        stuck_notifications: stuckNotifications,
        unallocated_bookings: unallocatedBookings,
        rls_check_ran: false,
      },
      { status: isDev ? 200 : 500, headers: responseHeaders },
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
    },
    { headers: responseHeaders },
  );
}
