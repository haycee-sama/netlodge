/** GET /api/v1/admin/operations/overview — operations admin dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

// M-X7 (Batch 6): the previous implementation fetched every `properties.status`
// and every `bookings.status` row into JS and tallied in a loop — an unbounded
// full-table scan into application memory. It also never checked `error` on any
// of its 8 queries, so a DB failure silently surfaced as zero counts (a
// misleading "all clear" dashboard).
//
// The replacement keeps the EXACT response shape (`properties` and `bookings`
// as `{status: count}` maps, plus the scalar counts) but:
//   - replaces the two unbounded row-scans with per-known-status `head:true`
//     count queries (zero rows fetched; only counts return);
//   - checks `error` on every query and returns `internal_error` on failure
//     instead of misleading zero totals;
//   - omits a status from the map when its count is zero, matching the
//     original "only present statuses appear" behavior.
//
// No RPC/index/migration is added (out of scope). The enum values are the
// known states from migrations 0004 (property_status) and 0031 (booking_status).
const PROPERTY_STATUSES = ["draft", "pending_verification", "verified", "rejected", "published", "unpublished", "archived", "suspended"] as const;
const BOOKING_STATUSES = ["draft", "pending_payment", "payment_processing", "confirmed", "checked_in", "occupied", "checked_out", "completed", "cancelled", "expired"] as const;

export function GET() {
  return withErrorHandling(async (logger) => {
    const { profileId } = await requirePermission("operations.properties.read_all");
    // API-1C Batch 3: expensive_read tier (10/min, fail-open). This route runs
    // bounded aggregate count queries across properties/users/bookings/units/
    // reviews/support_tickets. Tighter than the standard 60/min read bucket to
    // protect against compute/DB-cost abuse; fail-open so a Redis outage does
    // not take the operations dashboard offline.
    const rl = await enforceRateLimit(`${profileId}:ops:overview`, "expensive_read"); if (rl) return rl;
    const svc = serviceClient();

    // Property counts by status — per-status head:true count (no rows fetched).
    const propResults = await Promise.all(
      PROPERTY_STATUSES.map((st) => svc.from("properties").select("*", { count: "exact", head: true }).eq("status", st)),
    );
    const propErr = propResults.find((r) => r.error);
    if (propErr) {
      logger.error("[admin/operations/overview] properties count failed", { code: propErr.error?.code, message: propErr.error?.message });
      return fail("internal_error", "Overview unavailable");
    }
    const propCounts: Record<string, number> = {};
    PROPERTY_STATUSES.forEach((st, i) => {
      const c = propResults[i].count ?? 0;
      if (c > 0) propCounts[st] = c;
    });

    // User counts
    const [totalUsersQ, activeUsersQ] = await Promise.all([
      svc.from("profiles").select("*", { count: "exact", head: true }),
      svc.from("profiles").select("*", { count: "exact", head: true }).eq("account_status", "active"),
    ]);
    if (totalUsersQ.error || activeUsersQ.error) {
      logger.error("[admin/operations/overview] profiles count failed", { code: (totalUsersQ.error || activeUsersQ.error)?.code });
      return fail("internal_error", "Overview unavailable");
    }

    // Booking counts by status — per-status head:true count (no rows fetched).
    const bookingResults = await Promise.all(
      BOOKING_STATUSES.map((st) => svc.from("bookings").select("*", { count: "exact", head: true }).eq("status", st)),
    );
    const bookingErr = bookingResults.find((r) => r.error);
    if (bookingErr) {
      logger.error("[admin/operations/overview] bookings count failed", { code: bookingErr.error?.code, message: bookingErr.error?.message });
      return fail("internal_error", "Overview unavailable");
    }
    const bookingCounts: Record<string, number> = {};
    BOOKING_STATUSES.forEach((st, i) => {
      const c = bookingResults[i].count ?? 0;
      if (c > 0) bookingCounts[st] = c;
    });

    // Unit availability
    const [totalUnitsQ, availableUnitsQ] = await Promise.all([
      svc.from("units").select("*", { count: "exact", head: true }),
      svc.from("units").select("*", { count: "exact", head: true }).eq("status", "available"),
    ]);
    if (totalUnitsQ.error || availableUnitsQ.error) {
      logger.error("[admin/operations/overview] units count failed", { code: (totalUnitsQ.error || availableUnitsQ.error)?.code });
      return fail("internal_error", "Overview unavailable");
    }

    // Reviews pending moderation
    const [publishedReviewsQ, hiddenReviewsQ] = await Promise.all([
      svc.from("reviews").select("*", { count: "exact", head: true }).eq("status", "published"),
      svc.from("reviews").select("*", { count: "exact", head: true }).eq("status", "hidden"),
    ]);
    if (publishedReviewsQ.error || hiddenReviewsQ.error) {
      logger.error("[admin/operations/overview] reviews count failed", { code: (publishedReviewsQ.error || hiddenReviewsQ.error)?.code });
      return fail("internal_error", "Overview unavailable");
    }

    // Support tickets
    const openTicketsQ = await svc.from("support_tickets").select("*", { count: "exact", head: true }).in("status", ["open", "reopened"]);
    if (openTicketsQ.error) {
      logger.error("[admin/operations/overview] support_tickets count failed", { code: openTicketsQ.error.code, message: openTicketsQ.error.message });
      return fail("internal_error", "Overview unavailable");
    }

    return ok({
      properties: propCounts,
      users: { total: totalUsersQ.count ?? 0, active: activeUsersQ.count ?? 0 },
      bookings: bookingCounts,
      units: { total: totalUnitsQ.count ?? 0, available: availableUnitsQ.count ?? 0 },
      reviews: { published: publishedReviewsQ.count ?? 0, hidden: hiddenReviewsQ.count ?? 0 },
      support_tickets_open: openTicketsQ.count ?? 0,
    });
  });
}
