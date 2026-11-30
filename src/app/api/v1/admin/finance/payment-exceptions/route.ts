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

    // 2. Successful payments without a booking allocation.
    //    The `.not("booking_id", "in", "(select ...)")` value is a CONSTANT
    //    subquery string (no user input) — not an injection vector.
    const { data: unallocatedPayments } = await supabase
      .from("payment_attempts")
      .select(`id, reference, booking_id, amount_kobo, created_at`)
      .eq("status", "success")
      .not("booking_id", "in", `(select distinct booking_id from booking_financial_allocations where booking_id is not null)`)
      .limit(50);

    // 3. Confirmed bookings without successful payment (same constant-subquery form)
    const { data: bookingsWithoutPayment } = await supabase
      .from("bookings")
      .select(`id, reference, status, student_id, created_at`)
      .in("status", ["confirmed", "checked_in", "occupied", "checked_out", "completed"])
      .not("id", "in", `(select distinct booking_id from payment_attempts where booking_id is not null and status = 'success')`)
      .limit(50);

    // 4. Duplicate payment references (same booking, multiple successful attempts).
    //    The previous query selected a non-existent `count` column with no
    //    GROUP BY (audit H-V5 — structurally broken). Compute duplicates in JS
    //    from the fetched rows instead, so no DB aggregate/migration is needed.
    const { data: successfulAttempts } = await supabase
      .from("payment_attempts")
      .select(`id, reference, booking_id`)
      .eq("status", "success")
      .limit(500);
    const refCounts = new Map<string, { reference: string; booking_id: string | null; count: number }>();
    for (const a of successfulAttempts ?? []) {
      const key = a.reference;
      const entry = refCounts.get(key);
      if (entry) entry.count += 1;
      else refCounts.set(key, { reference: a.reference, booking_id: a.booking_id, count: 1 });
    }
    const duplicateRefs = [...refCounts.values()].filter((r) => r.count > 1).slice(0, 50);

    return ok({
      reconciliation_exceptions: reconciliationExceptions ?? [],
      unallocated_payments: unallocatedPayments ?? [],
      bookings_without_payment: bookingsWithoutPayment ?? [],
      duplicate_references: duplicateRefs,
      counts: {
        reconciliation_exceptions: reconciliationExceptions?.length ?? 0,
        unallocated_payments: unallocatedPayments?.length ?? 0,
        bookings_without_payment: bookingsWithoutPayment?.length ?? 0,
        duplicate_references: duplicateRefs.length,
      },
    });
  });
}
