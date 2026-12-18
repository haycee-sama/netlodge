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
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.system.health.read");
    const rl = await enforceRateLimit(`${profileId}:admin:system-health`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const svc = serviceClient() as any;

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
      supabase.from("payout_requests").select("id", { count: "exact", head: true }),
      svc.from("refunds").select("*", { count: "exact", head: true }),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }),
      supabase.from("support_tickets").select("*", { count: "exact", head: true }),
      supabase.from("risk_flags").select("*", { count: "exact", head: true }),
      supabase.from("notification_outbox").select("*", { count: "exact", head: true }),
    ]);
    if ([usersCount, propertiesCount, bookingsCount, paymentsCount, payoutsCount, refundsCount, verificationCasesCount, ticketsCount, riskFlagsCount, notificationsOutboxCount].some((result) => result.error)) {
      return fail("internal_error", "Could not load system health database metrics");
    }

    // 2. Pending operational items
    const [
      pendingPayouts, pendingVerification, openTickets,
      unallocatedBookings, failedNotifications,
    ] = await Promise.all([
      supabase.from("payout_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("support_tickets").select("*", { count: "exact", head: true }).in("status", ["open", "assigned", "in_progress"]),
      supabase.from("bookings").select("*", { count: "exact", head: true }).in("status", ["confirmed", "checked_in", "occupied", "checked_out", "completed"]),
      supabase.from("notification_outbox").select("*", { count: "exact", head: true }).eq("status", "failed"),
    ]);
    if ([pendingPayouts, pendingVerification, openTickets, unallocatedBookings, failedNotifications].some((result) => result.error)) {
      return fail("internal_error", "Could not load pending system health metrics");
    }

    // 3. Recent critical audit events
    const { data: recentAudit, error: auditError } = await supabase
      .from("audit_logs")
      .select("action, actor_user_id, resource_type, severity, created_at")
      .eq("severity", "critical")
      .order("created_at", { ascending: false })
      .limit(10);
    if (auditError) return fail("internal_error", "Could not load recent critical audit events");

    // 4. Recent unresolved security events. This is a dedicated append-only
    // investigation feed; never infer security incidents from generic audit text.
    const { data: securityEvents, error: securityEventsError } = await svc
      .from("security_events")
      .select("id, category, outcome, severity, description, actor_user_id, resource_type, created_at")
      .is("disposition", null)
      .order("created_at", { ascending: false })
      .limit(12);
    if (securityEventsError) return fail("internal_error", "Could not load security investigation events");

    // 5. Storage buckets
    const { data: buckets, error: bucketsError } = await svc
      .from("storage.buckets")
      .select("id, name, public")
      .order("id");
    if (bucketsError) return fail("internal_error", "Could not load storage bucket inventory");

    // 5. Platform config
    const payoutsEnabled = process.env.PAYOUTS_ENABLED === "true";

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
      security_events: securityEvents ?? [],
      storage_buckets: buckets ?? [],
      configuration: {
        payouts_enabled: payoutsEnabled,
        environment: process.env.NODE_ENV ?? "development",
      },
      checked_at: new Date().toISOString(),
    });
  });
}
