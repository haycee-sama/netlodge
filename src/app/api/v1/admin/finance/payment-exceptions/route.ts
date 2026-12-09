/** GET /api/v1/admin/finance/payment-exceptions — payment anomalies requiring investigation. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

const CONFIRMED_BOOKING_STATUSES = ["confirmed", "checked_in", "occupied", "checked_out", "completed"] as const;
const SCAN_LIMIT = 1000;
const ALLOCATION_SCAN_LIMIT = 5000;
const RESULT_LIMIT = 50;

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.reconciliation.read");
    const rl = await enforceRateLimit(`${profileId}:finance:exceptions`, "read");
    if (rl) return rl;
    const supabase = await createTypedClient();

    // Keep the scan bounded. Relationship comparisons are done here rather
    // than passing SQL subqueries to PostgREST filters.
    const [
      { data: reconciliationExceptions, error: reconciliationError },
      { data: successfulPayments, error: paymentsError },
      { data: confirmedBookings, error: bookingsError },
      { data: allocations, error: allocationsError },
    ] = await Promise.all([
      supabase
        .from("payment_attempts")
        .select("id, reference, booking_id, amount_kobo, status, reconciliation_status, created_at, bookings(id, reference, status)")
        .neq("reconciliation_status", "ok")
        .order("created_at", { ascending: false })
        .limit(RESULT_LIMIT),
      supabase
        .from("payment_attempts")
        .select("id, reference, booking_id, amount_kobo, created_at")
        .eq("status", "success")
        .not("booking_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(SCAN_LIMIT),
      supabase
        .from("bookings")
        .select("id, reference, status, student_id, created_at")
        .in("status", [...CONFIRMED_BOOKING_STATUSES])
        .order("created_at", { ascending: false })
        .limit(SCAN_LIMIT),
      supabase
        .from("booking_financial_allocations")
        .select("booking_id")
        .limit(ALLOCATION_SCAN_LIMIT),
    ]);

    if (reconciliationError || paymentsError || bookingsError || allocationsError) {
      return fail("internal_error", "Could not load payment exception data");
    }

    const allocatedBookingIds = new Set((allocations ?? []).map((row) => row.booking_id));
    const paidBookingIds = new Set((successfulPayments ?? []).map((payment) => payment.booking_id).filter(Boolean));

    const unallocatedPayments = (successfulPayments ?? [])
      .filter((payment) => payment.booking_id && !allocatedBookingIds.has(payment.booking_id))
      .slice(0, RESULT_LIMIT);

    const bookingsWithoutPayment = (confirmedBookings ?? [])
      .filter((booking) => !paidBookingIds.has(booking.id))
      .slice(0, RESULT_LIMIT);

    const attemptsByBooking = new Map<string, Array<{ id: string; reference: string; amount_kobo: number; created_at: string }>>();
    for (const payment of successfulPayments ?? []) {
      if (!payment.booking_id) continue;
      const attempts = attemptsByBooking.get(payment.booking_id) ?? [];
      attempts.push({
        id: payment.id,
        reference: payment.reference,
        amount_kobo: payment.amount_kobo,
        created_at: payment.created_at,
      });
      attemptsByBooking.set(payment.booking_id, attempts);
    }
    const duplicatePaymentAttempts = Array.from(attemptsByBooking.entries())
      .filter(([, attempts]) => attempts.length > 1)
      .slice(0, RESULT_LIMIT)
      .map(([booking_id, attempts]) => ({ booking_id, attempts }));

    return ok({
      reconciliation_exceptions: reconciliationExceptions ?? [],
      unallocated_payments: unallocatedPayments,
      bookings_without_payment: bookingsWithoutPayment,
      duplicate_payment_attempts: duplicatePaymentAttempts,
      counts: {
        reconciliation_exceptions: reconciliationExceptions?.length ?? 0,
        unallocated_payments: unallocatedPayments.length,
        bookings_without_payment: bookingsWithoutPayment.length,
        duplicate_payment_attempts: duplicatePaymentAttempts.length,
      },
      scan_limits: {
        successful_payments: SCAN_LIMIT,
        confirmed_bookings: SCAN_LIMIT,
        allocations: ALLOCATION_SCAN_LIMIT,
        result_limit: RESULT_LIMIT,
      },
    });
  });
}
