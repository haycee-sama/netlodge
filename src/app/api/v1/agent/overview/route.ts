/** GET /api/v1/agent/overview — comprehensive agent dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { isActiveAgentAssignment } from "@/lib/api/assignment";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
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

    const { data: assignments, error: assignmentsError } = await supabase
      .from("property_agent_assignments")
      .select("id, status, property_id, scope, starts_at, expires_at, revoked_at")
      .eq("agent_user_id", profileId);
    if (assignmentsError) return fail("internal_error", "Could not load agent assignments");
    const all = assignments ?? [];
    const now = Date.now();
    const active = all.filter((a) => isActiveAgentAssignment(a, now));
    const activePropertyIds = new Set(active.map((a) => a.property_id));

    // The overview uses service_role for aggregate counts because the source
    // tables have stricter RLS. Build each property scope from the caller's
    // effective grants first; an assignment alone must never expose bookings
    // or reporting metrics.
    const effectivePermissionsByAssignment = new Map<string, Set<string>>();
    if (active.length > 0) {
      const { data: effectiveGrants, error: grantsError } = await supabase.rpc(
        "get_effective_agent_assignment_permissions",
        { p_assignment_ids: active.map((assignment) => assignment.id) },
      );
      if (grantsError) return fail("internal_error", "Could not load effective Agent capabilities");
      for (const grant of effectiveGrants ?? []) {
        const codes = effectivePermissionsByAssignment.get(grant.assignment_id) ?? new Set<string>();
        codes.add(grant.permission_code);
        effectivePermissionsByAssignment.set(grant.assignment_id, codes);
      }
    }

    const hasPropertyCapability = (propertyId: string, capability: string) =>
      active.some((assignment) =>
        assignment.property_id === propertyId &&
        effectivePermissionsByAssignment.get(assignment.id)?.has(capability),
      );

    const unitPropertyIds = Array.from(activePropertyIds).filter((propertyId) =>
      hasPropertyCapability(propertyId, "agent.units.manage_assigned") ||
      hasPropertyCapability(propertyId, "agent.maintenance.read_assigned") ||
      hasPropertyCapability(propertyId, "agent.inspections.read_assigned") ||
      hasPropertyCapability(propertyId, "agent.operations.reports.read_assigned"),
    );
    const bookingPropertyIds = Array.from(activePropertyIds).filter((propertyId) =>
      hasPropertyCapability(propertyId, "agent.bookings.coordinate_assigned") ||
      hasPropertyCapability(propertyId, "agent.operations.reports.read_assigned"),
    );
    const reportPropertyIds = Array.from(activePropertyIds).filter((propertyId) =>
      hasPropertyCapability(propertyId, "agent.operations.reports.read_assigned"),
    );

    const { data: agentProfile, error: agentProfileError } = await supabase
      .from("agent_profiles")
      .select("verification_status, verified_at, professional_title, agency_name")
      .eq("user_id", profileId)
      .maybeSingle();
    if (agentProfileError) return fail("internal_error", "Could not load agent profile");

    let unitCount = 0;
    let bookingCount = 0;
    let convCount = 0;
    let reviewCount = 0;
    let unreadNotifs = 0;
    let ticketCount = 0;

    if (unitPropertyIds.length > 0) {
      const { count: uc, error: unitsError } = await supabase
        .from("units").select("*", { count: "exact", head: true }).in("property_id", unitPropertyIds);
      if (unitsError) return fail("internal_error", "Could not load assigned units");
      unitCount = uc ?? 0;
    }
    if (bookingPropertyIds.length > 0) {
      const { count: bc, error: bookingsError } = await svc
        .from("bookings").select("*", { count: "exact", head: true }).in("property_id", bookingPropertyIds);
      if (bookingsError) return fail("internal_error", "Could not load assigned bookings");
      bookingCount = bc ?? 0;
    }
    if (reportPropertyIds.length > 0) {
      const { count: rc, error: reviewsError } = await svc
        .from("reviews").select("*", { count: "exact", head: true })
        .in("property_id", reportPropertyIds).eq("status", "published");
      if (reviewsError) return fail("internal_error", "Could not load assigned reviews");
      reviewCount = rc ?? 0;
    }

    const { count: cc, error: conversationsError } = await supabase.from("conversations").select("*", { count: "exact", head: true }).eq("agent_id", profileId);
    if (conversationsError) return fail("internal_error", "Could not load agent conversations");
    convCount = cc ?? 0;

    const { count: nc, error: notificationsError } = await supabase.from("notifications").select("*", { count: "exact", head: true }).eq("user_id", profileId).is("read_at", null);
    if (notificationsError) return fail("internal_error", "Could not load agent notifications");
    unreadNotifs = nc ?? 0;

    const { count: tc, error: ticketsError } = await supabase.from("support_tickets").select("*", { count: "exact", head: true }).eq("requester_id", profileId);
    if (ticketsError) return fail("internal_error", "Could not load agent support tickets");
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
