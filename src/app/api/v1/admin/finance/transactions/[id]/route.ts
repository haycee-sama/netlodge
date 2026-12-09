/** GET /api/v1/admin/finance/transactions/[id] — transaction detail with linked records. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid transaction id");
    const { profileId } = await requirePermission("finance.transactions.read");
    const rl = await enforceRateLimit(`${profileId}:finance:transaction:detail`, "read"); if (rl) return rl;

    const supabase = await createTypedClient();
    // Try payment_attempts first
    const { data: payment, error } = await supabase
      .from("payment_attempts")
      .select(`id, booking_id, student_id, reference, amount_kobo, currency, status, provider_verified_at, failure_reason, reconciliation_status, reconciliation_notes, provider_tx_ref, created_at, updated_at,
        bookings(id, reference, student_id, property_id, status, check_in_date, check_out_date, rental_period, hold_expires_at, cancellation_reason, cancelled_at, created_at, updated_at,
          booking_cost_breakdowns(id, booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, service_fee_rate_pct, finding_fee_rate_pct, fee_rule_version, created_at),
          booking_financial_allocations(id, booking_id, payment_attempt_id, transaction_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, referrer_user_id, referrer_attributed, currency, created_at))`)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error) return fail("internal_error", "Could not load payment transaction");
    if (!payment) {
      // Try as a booking id
      const { data: booking, error: be } = await supabase
        .from("bookings")
        .select(`id, reference, student_id, property_id, status, check_in_date, check_out_date, rental_period, hold_expires_at, cancellation_reason, cancelled_at, created_at, updated_at,
          payment_attempts(id, booking_id, student_id, reference, amount_kobo, currency, status, provider_verified_at, failure_reason, reconciliation_status, reconciliation_notes, provider_tx_ref, created_at, updated_at),
          booking_cost_breakdowns(id, booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, service_fee_rate_pct, finding_fee_rate_pct, fee_rule_version, created_at),
          booking_financial_allocations(id, booking_id, payment_attempt_id, transaction_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, referrer_user_id, referrer_attributed, currency, created_at)`)
        .eq("id", parsed.data)
        .maybeSingle();
      if (be) return fail("internal_error", "Could not load booking transaction");
      if (!booking) return fail("not_found", "Transaction not available");
      // Get ledger entries for this booking
      const svc = serviceClient();
      const { data: ledgerEntries, error: ledgerError } = await svc
        .from("financial_ledger_entries")
        .select("id, transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, debit_kobo, credit_kobo, currency, description, effective_at, created_at, actor_user_id, reversal_of_id")
        .eq("booking_id", parsed.data)
        .order("created_at", { ascending: true });
      if (ledgerError) return fail("internal_error", "Could not load booking ledger entries");
      return ok({ type: "booking", booking, ledger_entries: ledgerEntries ?? [] });
    }

    // Get ledger entries linked to this payment attempt
    const svc = serviceClient();
    const { data: ledgerEntries, error: ledgerError } = await svc
      .from("financial_ledger_entries")
      .select("id, transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, debit_kobo, credit_kobo, currency, description, effective_at, created_at, actor_user_id, reversal_of_id")
      .eq("payment_attempt_id", parsed.data)
      .order("created_at", { ascending: true });
    if (ledgerError) return fail("internal_error", "Could not load payment ledger entries");

    return ok({
      type: "payment",
      payment,
      ledger_entries: ledgerEntries ?? [],
    });
  });
}
