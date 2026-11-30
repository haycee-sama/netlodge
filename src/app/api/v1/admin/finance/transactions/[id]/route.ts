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

// The bookings / booking_cost_breakdowns / booking_financial_allocations
// relationships are intentionally left as `*` for now: there is no frontend
// consumer of this route's body, these tables hold no provider secrets, and
// enumerating all their columns would make the selection fragile to future
// schema additions (a new column would silently vanish from the debug view).
// If a real consumer is added, or if sensitive columns are introduced on these
// tables, narrow them to an explicit list at that point. Tracked as a Batch 5
// deferred dependency in docs/api/API_2_BATCH_5_REPORT.md.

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
      .select(`${PAYMENT_ATTEMPTS_COLUMNS}, bookings(*, booking_cost_breakdowns(*), booking_financial_allocations(*))`)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error || !payment) {
      // Try as a booking id
      const { data: booking, error: be } = await supabase
        .from("bookings")
        .select(`*, payment_attempts(${PAYMENT_ATTEMPTS_COLUMNS}), booking_cost_breakdowns(*), booking_financial_allocations(*)`)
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
