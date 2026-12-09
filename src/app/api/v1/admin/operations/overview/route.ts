/** GET /api/v1/admin/operations/overview — operations admin dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("operations.properties.read_all");
    const rl = await enforceRateLimit(`${profileId}:ops:overview`, "read"); if (rl) return rl;
    const svc = serviceClient();

    // Property counts by status
    const { data: propStats, error: propStatsError } = await svc.from("properties").select("status");
    if (propStatsError) return fail("internal_error", "Could not load property metrics");
    const propCounts: Record<string, number> = {};
    for (const p of propStats ?? []) { propCounts[p.status] = (propCounts[p.status] ?? 0) + 1; }

    // User counts
    const { count: totalUsers, error: totalUsersError } = await svc.from("profiles").select("*", { count: "exact", head: true });
    if (totalUsersError) return fail("internal_error", "Could not load user metrics");
    const { count: activeUsers, error: activeUsersError } = await svc.from("profiles").select("*", { count: "exact", head: true }).eq("account_status", "active");
    if (activeUsersError) return fail("internal_error", "Could not load active-user metrics");

    // Booking counts by status
    const { data: bookingStats, error: bookingStatsError } = await svc.from("bookings").select("status");
    if (bookingStatsError) return fail("internal_error", "Could not load booking metrics");
    const bookingCounts: Record<string, number> = {};
    for (const b of bookingStats ?? []) { bookingCounts[b.status] = (bookingCounts[b.status] ?? 0) + 1; }

    // Unit availability
    const { count: totalUnits, error: totalUnitsError } = await svc.from("units").select("*", { count: "exact", head: true });
    if (totalUnitsError) return fail("internal_error", "Could not load unit metrics");
    const { count: availableUnits, error: availableUnitsError } = await svc.from("units").select("*", { count: "exact", head: true }).eq("status", "available");
    if (availableUnitsError) return fail("internal_error", "Could not load availability metrics");

    // Reviews pending moderation
    const { count: publishedReviews, error: publishedReviewsError } = await svc.from("reviews").select("*", { count: "exact", head: true }).eq("status", "published");
    if (publishedReviewsError) return fail("internal_error", "Could not load published-review metrics");
    const { count: hiddenReviews, error: hiddenReviewsError } = await svc.from("reviews").select("*", { count: "exact", head: true }).eq("status", "hidden");
    if (hiddenReviewsError) return fail("internal_error", "Could not load hidden-review metrics");

    // Support tickets
    const { count: openTickets, error: openTicketsError } = await svc.from("support_tickets").select("*", { count: "exact", head: true }).in("status", ["open", "reopened"]);
    if (openTicketsError) return fail("internal_error", "Could not load support-ticket metrics");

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
