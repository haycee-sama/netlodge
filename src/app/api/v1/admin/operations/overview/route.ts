/** GET /api/v1/admin/operations/overview — operations admin dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("operations.properties.read_all");
    // API-1C Batch 3: expensive_read tier (10/min, fail-open). This route runs
    // 8 aggregate count queries across properties/users/bookings/units/reviews/
    // support_tickets. Tighter than the standard 60/min read bucket to protect
    // against compute/DB-cost abuse; fail-open so a Redis outage does not take
    // the operations dashboard offline.
    const rl = await enforceRateLimit(`${profileId}:ops:overview`, "expensive_read"); if (rl) return rl;
    const svc = serviceClient();

    // Property counts by status
    const { data: propStats } = await svc.from("properties").select("status");
    const propCounts: Record<string, number> = {};
    for (const p of propStats ?? []) { propCounts[p.status] = (propCounts[p.status] ?? 0) + 1; }

    // User counts
    const { count: totalUsers } = await svc.from("profiles").select("*", { count: "exact", head: true });
    const { count: activeUsers } = await svc.from("profiles").select("*", { count: "exact", head: true }).eq("account_status", "active");

    // Booking counts by status
    const { data: bookingStats } = await svc.from("bookings").select("status");
    const bookingCounts: Record<string, number> = {};
    for (const b of bookingStats ?? []) { bookingCounts[b.status] = (bookingCounts[b.status] ?? 0) + 1; }

    // Unit availability
    const { count: totalUnits } = await svc.from("units").select("*", { count: "exact", head: true });
    const { count: availableUnits } = await svc.from("units").select("*", { count: "exact", head: true }).eq("status", "available");

    // Reviews pending moderation
    const { count: publishedReviews } = await svc.from("reviews").select("*", { count: "exact", head: true }).eq("status", "published");
    const { count: hiddenReviews } = await svc.from("reviews").select("*", { count: "exact", head: true }).eq("status", "hidden");

    // Support tickets
    const { count: openTickets } = await svc.from("support_tickets").select("*", { count: "exact", head: true }).in("status", ["open", "reopened"]);

    return ok({
      properties: propCounts,
      users: { total: totalUsers ?? 0, active: activeUsers ?? 0 },
      bookings: bookingCounts,
      units: { total: totalUnits ?? 0, available: availableUnits ?? 0 },
      reviews: { published: publishedReviews ?? 0, hidden: hiddenReviews ?? 0 },
      support_tickets_open: openTickets ?? 0,
    });
  });
}
