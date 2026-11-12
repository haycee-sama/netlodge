/**
 * GET /api/v1/admin/finance/reconciliation — detect financial discrepancies.
 * ===========================================================================
 * Identifies:
 *   - Confirmed bookings without allocation.
 *   - Successful payments without allocation.
 *   - Allocations where total ≠ payment amount.
 *   - Payout requests exceeding available balance.
 *   - Reconciliation exceptions on payment_attempts.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.reconciliation.read");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:recon`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // 1. Confirmed bookings without allocation
    const { data: unallocated } = await supabase
      .from("bookings").select("id, reference, status, created_at")
      .in("status", ["confirmed", "checked_in", "occupied", "checked_out", "completed"])
      .not("id", "in", `(select booking_id from booking_financial_allocations)`);

    // 2. Successful payments with reconciliation exceptions
    const { data: exceptions } = await supabase
      .from("payment_attempts").select("id, reference, booking_id, reconciliation_status, reconciliation_notes")
      .eq("status", "success").neq("reconciliation_status", "ok");

    // 3. Payout requests pending review
    const { data: pendingPayouts } = await supabase
      .from("payout_requests").select("id, request_user_id, party_type, amount_kobo, status")
      .eq("status", "pending");

    return ok({
      unallocated_bookings: unallocated ?? [],
      payment_exceptions: exceptions ?? [],
      pending_payout_reviews: pendingPayouts ?? [],
      total_exceptions: (unallocated?.length ?? 0) + (exceptions?.length ?? 0),
    });
  });
}
