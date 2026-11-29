/** GET /api/v1/landlord/overview — comprehensive landlord dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.properties.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:overview:get`, "read"); if (rl) return rl;
    // API-1C Batch 2: all queries below are self-scoped — bookings/reviews via
    // owns_property RLS, payout_requests via request_user_id = self_profile_id,
    // property_agent_assignments via landlord_user_id RLS, and get_user_balance
    // has a caller-identity check. service-role was unnecessary here.
    const supabase = await createTypedClient();

    // Ownership
    const { data: ownerships } = await supabase
      .from("property_ownerships").select("property_id").eq("landlord_user_id", profileId);
    const propIds = (ownerships ?? []).map(o => o.property_id);

    let published = 0, draft = 0, pendingVerification = 0, unpublished = 0;
    let unitCount = 0;
    let recentBookings: { id: string; reference: string; status: string; check_in_date: string; student_id: string }[] = [];

    if (propIds.length > 0) {
      const { data: props } = await supabase
        .from("properties").select("id, status").in("id", propIds);
      for (const p of props ?? []) {
        if (p.status === "published") published++;
        else if (p.status === "draft") draft++;
        else if (p.status === "pending_verification") pendingVerification++;
        else unpublished++;
      }
      const { count: uc } = await supabase
        .from("units").select("*", { count: "exact", head: true }).in("property_id", propIds);
      unitCount = uc ?? 0;

      // Bookings on owned properties
      const { data: bookings } = await supabase
        .from("bookings")
        .select("id, reference, status, check_in_date, student_id")
        .in("property_id", propIds)
        .order("created_at", { ascending: false })
        .limit(10);
      recentBookings = bookings ?? [];
    }

    // Booking status counts
    const bookingStatuses = recentBookings.map(b => b.status);
    const bookingCounts = {
      total: recentBookings.length,
      active: bookingStatuses.filter(s => ["confirmed", "checked_in", "occupied"].includes(s)).length,
      completed: bookingStatuses.filter(s => ["completed", "checked_out"].includes(s)).length,
      pending: bookingStatuses.filter(s => ["pending_payment", "payment_processing"].includes(s)).length,
    };

    // Conversations count
    const { count: convCount } = await supabase
      .from("conversations").select("*", { count: "exact", head: true }).eq("landlord_id", profileId);

    // Reviews count (on owned properties)
    let reviewCount = 0;
    if (propIds.length > 0) {
      const { count: rc } = await supabase
        .from("reviews").select("*", { count: "exact", head: true })
        .in("property_id", propIds).eq("status", "published");
      reviewCount = rc ?? 0;
    }

    // Payout requests
    const { count: pendingPayouts } = await supabase
      .from("payout_requests").select("*", { count: "exact", head: true })
      .eq("request_user_id", profileId).eq("status", "pending");

    // Unread notifications
    const { count: unreadNotifs } = await supabase
      .from("notifications").select("*", { count: "exact", head: true })
      .eq("user_id", profileId).is("read_at", null);

    // Support tickets
    const { count: ticketCount } = await supabase
      .from("support_tickets").select("*", { count: "exact", head: true })
      .eq("requester_id", profileId);

    // Agent assignments on owned properties
    let agentCount = 0;
    if (propIds.length > 0) {
      const { count: ac } = await supabase
        .from("property_agent_assignments").select("*", { count: "exact", head: true })
        .in("property_id", propIds).eq("status", "approved");
      agentCount = ac ?? 0;
    }

    // Landlord profile
    const { data: lp } = await supabase
      .from("landlord_profiles").select("verification_status, verified_at, payouts_enabled").eq("user_id", profileId).maybeSingle();

    // Finance: available balance
    const { data: balanceData } = await supabase.rpc("get_user_balance", { p_user_id: profileId, p_party_type: "landlord" });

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
