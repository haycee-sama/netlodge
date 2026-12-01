/**
 * GET /api/v1/admin/system-health — platform health + security overview.
 * ===========================================================================
 * Phase 9 remaining item: closes the gap from the audit — no admin-facing
 * system-health or security dashboard endpoint existed. Only the
 * background cron/security-drift worker was present.
 *
 * Returns:
 *   - Database stats: table counts for key entities
 *   - Recent audit events: last 10 critical-severity audit logs
 *   - Cron worker status: last run timestamps (derived from audit logs)
 *   - Storage bucket inventory: bucket IDs + public/private flags
 *   - Pending operational items: unallocated bookings, pending payouts,
 *     pending verification cases, open support tickets
 *   - Configuration: PAYOUTS_ENABLED flag, key platform settings
 *
 * Permission: admin.system.health.read (added in Phase 3 migration 0073).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClientUntyped } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.system.health.read");
    const rl = await enforceRateLimit(`${profileId}:admin:system-health`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Use the untyped service client: `refunds` and the Storage API are not
    // in database.types.ts (pre-existing stale types). serviceClientUntyped()
    // avoids `as any` at the call site.
    const svc = serviceClientUntyped();

    // M-X7 (Batch 6): check `error` on every count/scan query. A DB failure
    // must surface as `internal_error`, not misleading zero counts. The
    // storage.listBuckets call keeps its own try/catch (it is best-effort and
    // must not break the health endpoint).
    const failOnErr = (label: string, ...qs: { error: { code?: string; message?: string } | null }[]) => {
      const err = qs.find((q) => q.error);
      if (err) {
        console.error(`[admin/system-health] ${label} failed`, { code: err.error?.code, message: err.error?.message });
        return fail("internal_error", "Health check unavailable");
      }
      return null;
    };

    // 1. Table counts (key entities)
    const [
      usersCount, propertiesCount, bookingsCount, paymentsCount,
      payoutsCount, refundsCount, verificationCasesCount, ticketsCount,
      riskFlagsCount, notificationsOutboxCount,
    ] = await Promise.all([
      supabase.from("profiles").select("*", { count: "exact", head: true }),
      supabase.from("properties").select("*", { count: "exact", head: true }),
      supabase.from("bookings").select("*", { count: "exact", head: true }),
      supabase.from("payment_attempts").select("*", { count: "exact", head: true }),
      supabase.from("payout_requests").select("*", { count: "exact", head: true }),
      svc.from("refunds").select("*", { count: "exact", head: true }),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }),
      supabase.from("support_tickets").select("*", { count: "exact", head: true }),
      supabase.from("risk_flags").select("*", { count: "exact", head: true }),
      supabase.from("notification_outbox").select("*", { count: "exact", head: true }),
    ]);
    let e = failOnErr("table counts", usersCount, propertiesCount, bookingsCount, paymentsCount, payoutsCount, refundsCount, verificationCasesCount, ticketsCount, riskFlagsCount, notificationsOutboxCount);
    if (e) return e;

    // 2. Pending operational items
    const [
      pendingPayouts, pendingVerification, openTickets,
      unallocatedBookings, failedNotifications,
    ] = await Promise.all([
      supabase.from("payout_requests").select("*", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("support_tickets").select("*", { count: "exact", head: true }).in("status", ["open", "assigned", "in_progress"]),
      supabase.from("bookings").select("*", { count: "exact", head: true }).in("status", ["confirmed", "checked_in", "occupied", "checked_out", "completed"]),
      supabase.from("notification_outbox").select("*", { count: "exact", head: true }).eq("status", "failed"),
    ]);
    e = failOnErr("pending counts", pendingPayouts, pendingVerification, openTickets, unallocatedBookings, failedNotifications);
    if (e) return e;

    // 3. Recent critical audit events (bounded: .limit(10))
    const { data: recentAudit, error: auditErr } = await supabase
      .from("audit_logs")
      .select("action, actor_user_id, resource_type, severity, created_at")
      .eq("severity", "critical")
      .order("created_at", { ascending: false })
      .limit(10);
    if (auditErr) {
      console.error("[admin/system-health] audit_logs query failed", { code: auditErr.code, message: auditErr.message });
      return fail("internal_error", "Health check unavailable");
    }

    // 4. Storage buckets — use the Storage API (listBuckets) instead of the
    //    fragile `.from("storage.buckets")` PostgREST query, which is not a
    //    real table and can silently return [] or error (audit H-V6). Wrap in
    //    try/catch so a storage failure can't break the whole health endpoint.
    let buckets: { id: string; name: string; public: boolean }[] = [];
    try {
      const { data: bucketData, error: bucketError } = await svc.storage.listBuckets();
      if (!bucketError && bucketData) {
        buckets = bucketData.map((b: { id: string; name: string; public: boolean }) => ({
          id: b.id, name: b.name, public: b.public,
        }));
      } else if (bucketError) {
        console.error("[admin/system-health] storage listBuckets failed", { message: bucketError.message });
      }
    } catch (e) {
      console.error("[admin/system-health] storage listBuckets threw", { message: (e as Error).message });
    }

    // 5. Platform config — expose only the operational boolean flag, not the
    //    raw NODE_ENV name (audit H-V6 — internal env-name leak).
    const payoutsEnabled = process.env.PAYOUTS_ENABLED === "true";
    const isProduction = process.env.NODE_ENV === "production";

    return ok({
      database: {
        users: usersCount.count ?? 0,
        properties: propertiesCount.count ?? 0,
        bookings: bookingsCount.count ?? 0,
        payment_attempts: paymentsCount.count ?? 0,
        payout_requests: payoutsCount.count ?? 0,
        refunds: refundsCount.count ?? 0,
        verification_cases: verificationCasesCount.count ?? 0,
        support_tickets: ticketsCount.count ?? 0,
        risk_flags: riskFlagsCount.count ?? 0,
        notification_outbox: notificationsOutboxCount.count ?? 0,
      },
      pending: {
        payouts: pendingPayouts.count ?? 0,
        verification_cases: pendingVerification.count ?? 0,
        open_tickets: openTickets.count ?? 0,
        active_bookings: unallocatedBookings.count ?? 0,
        failed_notifications: failedNotifications.count ?? 0,
      },
      recent_critical_events: recentAudit ?? [],
      storage_buckets: buckets,
      configuration: {
        payouts_enabled: payoutsEnabled,
        is_production: isProduction,
      },
      checked_at: new Date().toISOString(),
    });
  });
}
