/**
 * GET /api/v1/admin/finance/reconciliation — detect financial discrepancies.
 * Identifies confirmed bookings without allocations, payment exceptions, and
 * pending payout reviews. Scans are explicitly bounded for predictable cost.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

const CONFIRMED_BOOKING_STATUSES = ["confirmed", "checked_in", "occupied", "checked_out", "completed"] as const;
const SCAN_LIMIT = 1000;
const ALLOCATION_SCAN_LIMIT = 5000;
const RESULT_LIMIT = 100;

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.reconciliation.read");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:recon`, "read");
    if (rl) return rl;
    const supabase = await createTypedClient();

    // Avoid unsupported SQL-subquery strings inside PostgREST .not(..., "in", ...).
    const [
      { data: confirmedBookings, error: bookingsError },
      { data: allocations, error: allocationsError },
      { data: exceptions, error: exceptionsError },
      { data: pendingPayouts, error: payoutsError },
    ] = await Promise.all([
      supabase
        .from("bookings")
        .select("id, reference, status, created_at")
        .in("status", [...CONFIRMED_BOOKING_STATUSES])
        .order("created_at", { ascending: false })
        .limit(SCAN_LIMIT),
      supabase
        .from("booking_financial_allocations")
        .select("booking_id")
        .limit(ALLOCATION_SCAN_LIMIT),
      supabase
        .from("payment_attempts")
        .select("id, reference, booking_id, reconciliation_status, reconciliation_notes, created_at")
        .eq("status", "success")
        .neq("reconciliation_status", "ok")
        .order("created_at", { ascending: false })
        .limit(RESULT_LIMIT),
      supabase
        .from("payout_requests")
        .select("id, request_user_id, party_type, amount_kobo, status, created_at")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(RESULT_LIMIT),
    ]);

    if (bookingsError || allocationsError || exceptionsError || payoutsError) {
      return fail("internal_error", "Could not load financial reconciliation data");
    }

    const allocatedBookingIds = new Set((allocations ?? []).map((row) => row.booking_id));
    const unallocatedBookings = (confirmedBookings ?? [])
      .filter((booking) => !allocatedBookingIds.has(booking.id))
      .slice(0, RESULT_LIMIT);

    return ok({
      unallocated_bookings: unallocatedBookings,
      payment_exceptions: exceptions ?? [],
      pending_payout_reviews: pendingPayouts ?? [],
      counts: {
        unallocated_bookings: unallocatedBookings.length,
        payment_exceptions: exceptions?.length ?? 0,
        pending_payout_reviews: pendingPayouts?.length ?? 0,
        total_exceptions:
          unallocatedBookings.length +
          (exceptions?.length ?? 0) +
          (pendingPayouts?.length ?? 0),
      },
      scan_limits: {
        confirmed_bookings: SCAN_LIMIT,
        allocations: ALLOCATION_SCAN_LIMIT,
        result_limit: RESULT_LIMIT,
      },
    });
  });
}
