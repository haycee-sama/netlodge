/** GET /api/v1/admin/finance/payment-exceptions — payment anomalies requiring investigation. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.reconciliation.read");
    const rl = await enforceRateLimit(`${profileId}:finance:exceptions`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // 1. Payments with reconciliation exceptions
    const { data: reconciliationExceptions } = await supabase
      .from("payment_attempts")
      .select(`id, reference, booking_id, amount_kobo, status, reconciliation_status, created_at,
        bookings(id, reference, status)`)
      .neq("reconciliation_status", "ok")
      .order("created_at", { ascending: false })
      .limit(100);

    // 2. Successful payments without a booking allocation
    const { data: unallocatedPayments } = await supabase
      .from("payment_attempts")
      .select(`id, reference, booking_id, amount_kobo, created_at`)
      .eq("status", "success")
      .not("booking_id", "in", `(select distinct booking_id from booking_financial_allocations where booking_id is not null)`)
      .limit(50);

    // 3. Confirmed bookings without successful payment
    const { data: bookingsWithoutPayment } = await supabase
      .from("bookings")
      .select(`id, reference, status, student_id, created_at`)
      .in("status", ["confirmed", "checked_in", "occupied", "checked_out", "completed"])
      .not("id", "in", `(select distinct booking_id from payment_attempts where booking_id is not null and status = 'success')`)
      .limit(50);

    // 4. Duplicate payment references (same booking, multiple attempts)
    const { data: duplicateRefs } = await supabase
      .from("payment_attempts")
      .select(`reference, booking_id, count`)
      .eq("status", "success")
      .limit(50);

    return ok({
      reconciliation_exceptions: reconciliationExceptions ?? [],
      unallocated_payments: unallocatedPayments ?? [],
      bookings_without_payment: bookingsWithoutPayment ?? [],
      counts: {
        reconciliation_exceptions: reconciliationExceptions?.length ?? 0,
        unallocated_payments: unallocatedPayments?.length ?? 0,
        bookings_without_payment: bookingsWithoutPayment?.length ?? 0,
      },
    });
  });
}
