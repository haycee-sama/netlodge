/** GET /api/v1/agent/overview — comprehensive agent dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { isActiveAgentAssignment } from "@/lib/api/assignment";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.assignments.read_own");
    const rl = await enforceRateLimit(`${profileId}:agent:overview:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const svc = serviceClient();

    const { data: assignments } = await supabase
      .from("property_agent_assignments")
      .select("id, status, property_id, scope, starts_at, expires_at, revoked_at")
      .eq("agent_user_id", profileId);
    const all = assignments ?? [];
    const now = Date.now();
    const active = all.filter((a) => isActiveAgentAssignment(a, now));
    const activePropertyIds = new Set(active.map((a) => a.property_id));

    const { data: agentProfile } = await supabase
      .from("agent_profiles")
      .select("verification_status, verified_at, professional_title, agency_name")
      .eq("user_id", profileId)
      .maybeSingle();

    let unitCount = 0;
    let bookingCount = 0;
    let convCount = 0;
    let reviewCount = 0;
    let unreadNotifs = 0;
    let ticketCount = 0;

    if (activePropertyIds.size > 0) {
      const propArr = Array.from(activePropertyIds);
      const { count: uc } = await supabase.from("units").select("*", { count: "exact", head: true }).in("property_id", propArr);
      unitCount = uc ?? 0;
      const { count: bc } = await svc.from("bookings").select("*", { count: "exact", head: true }).in("property_id", propArr);
      bookingCount = bc ?? 0;
      const { count: rc } = await svc.from("reviews").select("*", { count: "exact", head: true }).in("property_id", propArr).eq("status", "published");
      reviewCount = rc ?? 0;
    }

    const { count: cc } = await supabase.from("conversations").select("*", { count: "exact", head: true }).eq("agent_id", profileId);
    convCount = cc ?? 0;

    const { count: nc } = await supabase.from("notifications").select("*", { count: "exact", head: true }).eq("user_id", profileId).is("read_at", null);
    unreadNotifs = nc ?? 0;

    const { count: tc } = await supabase.from("support_tickets").select("*", { count: "exact", head: true }).eq("requester_id", profileId);
    ticketCount = tc ?? 0;

    return ok({
      agent_profile: agentProfile ?? null,
      assignments: {
        total: all.length,
        active: active.length,
        pending: all.filter(a => a.status === "pending").length,
        expired: all.filter(a => a.status === "expired").length,
        revoked: all.filter(a => a.status === "revoked").length,
      },
      assigned_properties: activePropertyIds.size,
      assigned_units: unitCount,
      stats: {
        bookings: bookingCount,
        conversations_count: convCount,
        reviews_count: reviewCount,
        unread_notifications: unreadNotifs,
        support_tickets_count: ticketCount,
      },
    });
  });
}
