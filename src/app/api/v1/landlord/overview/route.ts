/** GET /api/v1/landlord/overview — comprehensive landlord dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { isActiveAgentAssignment } from "@/lib/api/assignment";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.properties.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:overview:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const svc = serviceClient();

    // Ownership
    const { data: ownerships, error: ownershipError } = await supabase
      .from("property_ownerships").select("property_id").eq("landlord_user_id", profileId);
    if (ownershipError) return fail("internal_error", "Could not load landlord property ownerships");
    const propIds = (ownerships ?? []).map(o => o.property_id);

    let published = 0, draft = 0, pendingVerification = 0, unpublished = 0;
    let unitCount = 0;
    let recentBookings: { id: string; reference: string; status: string; check_in_date: string; student_id: string }[] = [];
    let bookingCounts = { total: 0, active: 0, completed: 0, pending: 0 };

    if (propIds.length > 0) {
      const { data: props, error: propsError } = await supabase
        .from("properties").select("id, status").in("id", propIds);
      if (propsError) return fail("internal_error", "Could not load landlord properties");
      for (const p of props ?? []) {
        if (p.status === "published") published++;
        else if (p.status === "draft") draft++;
        else if (p.status === "pending_verification") pendingVerification++;
        else unpublished++;
      }
      const { count: uc, error: unitsError } = await supabase
        .from("units").select("*", { count: "exact", head: true }).in("property_id", propIds);
      if (unitsError) return fail("internal_error", "Could not load landlord units");
      unitCount = uc ?? 0;

      // Bookings on owned properties
      const { data: bookings, error: bookingsError } = await svc
        .from("bookings")
        .select("id, reference, status, check_in_date, student_id")
        .in("property_id", propIds)
        .order("created_at", { ascending: false })
        .limit(10);
      if (bookingsError) return fail("internal_error", "Could not load landlord bookings");
      recentBookings = bookings ?? [];

      const [total, active, completed, pending] = await Promise.all([
        svc.from("bookings").select("*", { count: "exact", head: true }).in("property_id", propIds),
        svc.from("bookings").select("*", { count: "exact", head: true }).in("property_id", propIds).in("status", ["confirmed", "checked_in", "occupied"]),
        svc.from("bookings").select("*", { count: "exact", head: true }).in("property_id", propIds).in("status", ["completed", "checked_out"]),
        svc.from("bookings").select("*", { count: "exact", head: true }).in("property_id", propIds).in("status", ["pending_payment", "payment_processing"]),
      ]);
      if (total.error || active.error || completed.error || pending.error) {
        return fail("internal_error", "Could not calculate landlord booking metrics");
      }
      bookingCounts = {
        total: total.count ?? 0,
        active: active.count ?? 0,
        completed: completed.count ?? 0,
        pending: pending.count ?? 0,
      };
    }

    // Conversations count
    const { count: convCount, error: conversationsError } = await supabase
      .from("conversations").select("*", { count: "exact", head: true }).eq("landlord_id", profileId);
    if (conversationsError) return fail("internal_error", "Could not load landlord conversations");

    // Reviews count (on owned properties)
    let reviewCount = 0;
    if (propIds.length > 0) {
      const { count: rc, error: reviewsError } = await svc
        .from("reviews").select("*", { count: "exact", head: true })
        .in("property_id", propIds).eq("status", "published");
      if (reviewsError) return fail("internal_error", "Could not load landlord reviews");
      reviewCount = rc ?? 0;
    }

    // Payout requests
    const { count: pendingPayouts, error: payoutsError } = await svc
      .from("payout_requests").select("*", { count: "exact", head: true })
      .eq("request_user_id", profileId).eq("status", "pending");
    if (payoutsError) return fail("internal_error", "Could not load landlord payout requests");

    // Unread notifications
    const { count: unreadNotifs, error: notificationsError } = await supabase
      .from("notifications").select("*", { count: "exact", head: true })
      .eq("user_id", profileId).is("read_at", null);
    if (notificationsError) return fail("internal_error", "Could not load landlord notifications");

    // Support tickets
    const { count: ticketCount, error: ticketsError } = await supabase
      .from("support_tickets").select("*", { count: "exact", head: true })
      .eq("requester_id", profileId);
    if (ticketsError) return fail("internal_error", "Could not load landlord support tickets");

    // Agent assignments on owned properties
    let agentCount = 0;
    if (propIds.length > 0) {
      const { data: assignments, error: assignmentsError } = await svc
        .from("property_agent_assignments")
        .select("status, starts_at, expires_at, revoked_at")
        .in("property_id", propIds);
      if (assignmentsError) return fail("internal_error", "Could not load landlord agent assignments");
      agentCount = (assignments ?? []).filter((assignment) =>
        isActiveAgentAssignment(assignment, Date.now()),
      ).length;
    }

    // Landlord profile
    const { data: lp, error: landlordProfileError } = await supabase
      .from("landlord_profiles").select("verification_status, verified_at, payouts_enabled").eq("user_id", profileId).maybeSingle();
    if (landlordProfileError) return fail("internal_error", "Could not load landlord verification profile");

    // Finance: available balance
    // get_user_balance derives the caller from auth.uid() and rejects
    // service-role calls without a user session. Use the authenticated client
    // so the RPC's self-access guard is evaluated against this landlord.
    const { data: balanceData, error: balanceError } = await supabase.rpc("get_user_balance", { p_user_id: profileId, p_party_type: "landlord" });
    if (balanceError) return fail("internal_error", "Could not load landlord balance");

    return ok({
      properties: {
        total: propIds.length,
        published,
        draft,
        pending_verification: pendingVerification,
        unpublished,
      },
      units: unitCount,
      verification: lp ?? null,
      stats: {
        bookings: bookingCounts,
        conversations_count: convCount ?? 0,
        reviews_count: reviewCount,
        pending_payouts: pendingPayouts ?? 0,
        unread_notifications: unreadNotifs ?? 0,
        support_tickets_count: ticketCount ?? 0,
        active_agents: agentCount,
        available_balance_kobo: ((balanceData as { available_kobo?: number }[] | null)?.[0]?.available_kobo) ?? 0,
      },
      recent_bookings: recentBookings,
    });
  });
}
