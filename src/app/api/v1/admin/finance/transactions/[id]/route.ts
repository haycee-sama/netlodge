/** GET /api/v1/admin/finance/transactions/[id] — transaction detail with linked records. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

// L-6 (Batch 5): explicit column lists instead of `select("*")`.
//
// PAYMENT_ATTEMPTS_COLUMNS — the wildcard exposed Paystack provider secrets
// (`paystack_access_code`, `paystack_authorization_url`, `provider_response`)
// to any admin caller of this debug/explorer route. These are provider
// credentials/PII that should never reach a client, even an admin one. The
// explicit list below preserves every operational field the route is designed
// to surface (status, reference, amounts, reconciliation, failure reason) and
// drops the 3 secret fields. `provider_verified_at` is retained (a timestamp,
// not a secret). This route currently has NO frontend consumer (the
// transactions list links to /admin/finance/transactions/[id] but no page
// component exists), so narrowing carries no contract risk; if a future
// consumer needs a dropped field it must be added here explicitly.
const PAYMENT_ATTEMPTS_COLUMNS =
  "id, reference, booking_id, student_id, amount_kobo, currency, status, reconciliation_status, reconciliation_notes, failure_reason, provider_verified_at, created_at, updated_at";

// LEDGER_COLUMNS — identical to the column list in admin/finance/ledger/route.ts
// (the standalone ledger route). Drops the 5 internal columns no consumer reads
// (actor_user_id, effective_at, idempotency_key, payment_attempt_id,
// reversal_of_id). Kept in sync with that route; if either changes, update both.
const LEDGER_COLUMNS =
  "id, transaction_id, entry_type, source_type, source_id, booking_id, account_code, debit_kobo, credit_kobo, currency, description, created_at";

// L-6 (Batch 5.1): the three nested relationships below were retained as `*`
// in Batch 5 pending a column-by-column sensitivity review. That review found
// that `*` inappropriately exposed:
//   - bookings.student_id  (student PII identifier — not needed for a finance
//     detail view; this route is scoped to finance.transactions.read, not
//     student identity)
//   - bookings.notes        (free-text internal notes)
//   - bookings.cancelled_by (internal actor id), cancellation_reason,
//     hold_expires_at, property_id, updated_at (operational, not finance-purpose)
//   - booking_financial_allocations.allocation_snapshot (a jsonb blob duplicating
//     the typed kobo columns already returned — redundant bulk, flagged as a
//     "snapshot" by the Batch 5.1 directive)
//   - booking_cost_breakdowns.fee_rule_version (internal config versioning)
// Each nested selection is now an explicit allowlist of the columns that are
// demonstrably necessary for an admin finance transaction detail view. No
// frontend, application, test, or documented API consumer reads the body of
// this route (verified in Batch 5.1), so narrowing carries no contract risk; a
// future consumer that needs a dropped field must add it here explicitly.
const BOOKINGS_COLUMNS =
  "id, reference, status, check_in_date, check_out_date, rental_period, created_at";

const BOOKING_COST_BREAKDOWNS_COLUMNS =
  "id, booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, referrer_user_id, service_fee_rate_pct, finding_fee_rate_pct, created_at";

const BOOKING_FINANCIAL_ALLOCATIONS_COLUMNS =
  "id, booking_id, payment_attempt_id, transaction_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, referrer_user_id, referrer_attributed, created_at";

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
      .select(`${PAYMENT_ATTEMPTS_COLUMNS}, bookings(${BOOKINGS_COLUMNS}, booking_cost_breakdowns(${BOOKING_COST_BREAKDOWNS_COLUMNS}), booking_financial_allocations(${BOOKING_FINANCIAL_ALLOCATIONS_COLUMNS}))`)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error || !payment) {
      // Try as a booking id
      const { data: booking, error: be } = await supabase
        .from("bookings")
        .select(`${BOOKINGS_COLUMNS}, payment_attempts(${PAYMENT_ATTEMPTS_COLUMNS}), booking_cost_breakdowns(${BOOKING_COST_BREAKDOWNS_COLUMNS}), booking_financial_allocations(${BOOKING_FINANCIAL_ALLOCATIONS_COLUMNS})`)
        .eq("id", parsed.data)
        .maybeSingle();
      if (be || !booking) return fail("not_found", "Transaction not available");
      // Get ledger entries for this booking
      const svc = serviceClient();
      const { data: ledgerEntries } = await svc
        .from("financial_ledger_entries")
        .select(LEDGER_COLUMNS)
        .eq("booking_id", parsed.data)
        .order("created_at", { ascending: true });
      return ok({ type: "booking", booking, ledger_entries: ledgerEntries ?? [] });
    }

    // Get ledger entries linked to this payment attempt
    const svc = serviceClient();
    const { data: ledgerEntries } = await svc
      .from("financial_ledger_entries")
      .select(LEDGER_COLUMNS)
      .eq("payment_attempt_id", parsed.data)
      .order("created_at", { ascending: true });

    return ok({
      type: "payment",
      payment,
      ledger_entries: ledgerEntries ?? [],
    });
  });
}
