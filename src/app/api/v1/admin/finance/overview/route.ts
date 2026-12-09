/** GET /api/v1/admin/finance/overview — admin financial overview with full metrics.
 *
 * TD-06/TD-17: Enhanced with precise metric categories:
 *   - gross_booking_value: sum of total_kobo from confirmed+ bookings
 *   - cash_received: sum of successful payment amounts
 *   - service_fee_revenue: credit balance of account 2000
 *   - finding_fee_revenue: credit balance of account 2100
 *   - landlord_payable: credit balance of account 3000 (liability)
 *   - caution_fee_liability: credit balance of account 3200
 *   - outstanding_payouts: sum of pending payout amounts
 *   - reconciliation_exceptions: count of non-ok payment attempts
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.finance.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:overview`, "read"); if (rl) return rl;

    const svc = serviceClient();

    // Per-account ledger balances
    const { data: ledgerData, error: ledgerError } = await svc
      .from("financial_ledger_entries")
      .select("account_code, debit_kobo, credit_kobo");
    if (ledgerError) return fail("internal_error", "Could not load financial ledger metrics");
    const m = new Map<string, { debit: number; credit: number }>();
    for (const e of ledgerData ?? []) {
      const k = e.account_code as string;
      const v = m.get(k) ?? { debit: 0, credit: 0 };
      v.debit += Number(e.debit_kobo);
      v.credit += Number(e.credit_kobo);
      m.set(k, v);
    }
    const accounts = Array.from(m.entries()).map(([code, v]) => ({
      account_code: code,
      total_debit_kobo: v.debit,
      total_credit_kobo: v.credit,
      balance_kobo: v.debit - v.credit,
    }));

    // Gross booking value (confirmed+ bookings)
    const { data: confirmedBookings, error: confirmedBookingsError } = await svc
      .from("bookings")
      .select("id")
      .in("status", ["confirmed", "checked_in", "occupied", "checked_out", "completed"]);
    if (confirmedBookingsError) return fail("internal_error", "Could not load confirmed booking metrics");
    const bookingIds = (confirmedBookings ?? []).map((booking: { id: string }) => booking.id);
    let bookings: { total_kobo: number | null }[] = [];
    if (bookingIds.length > 0) {
      const { data: bookingCostRows, error: bookingCostsError } = await svc
        .from("booking_cost_breakdowns")
        .select("total_kobo")
        .in("booking_id", bookingIds);
      if (bookingCostsError) return fail("internal_error", "Could not load booking cost metrics");
      bookings = bookingCostRows ?? [];
    }
    const grossBookingValue = (bookings ?? []).reduce((s, b) => s + Number(b.total_kobo), 0);

    // Cash received (successful payments)
    const { data: payments, error: paymentsError } = await svc
      .from("payment_attempts")
      .select("amount_kobo")
      .eq("status", "success");
    if (paymentsError) return fail("internal_error", "Could not load successful payment metrics");
    const cashReceived = (payments ?? []).reduce((s, p) => s + Number(p.amount_kobo), 0);

    // Outstanding payouts
    const { count: pendingPayouts, error: payoutsError } = await svc
      .from("payout_requests")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending");
    if (payoutsError) return fail("internal_error", "Could not load pending payout metrics");

    // Reconciliation exceptions
    const { count: reconExceptions, error: reconciliationError } = await svc
      .from("payment_attempts")
      .select("*", { count: "exact", head: true })
      .neq("reconciliation_status", "ok");
    if (reconciliationError) return fail("internal_error", "Could not load reconciliation metrics");

    const bal = (code: string) => (m.get(code)?.credit ?? 0) - (m.get(code)?.debit ?? 0);

    return ok({
      accounts,
      metrics: {
        gross_booking_value_kobo: grossBookingValue,
        cash_received_kobo: cashReceived,
        service_fee_revenue_kobo: bal("2000"),
        finding_fee_revenue_kobo: bal("2100"),
        landlord_payable_kobo: bal("3000"),
        legal_fee_payable_kobo: bal("3100"),
        caution_fee_liability_kobo: bal("3200"),
        referrer_payable_kobo: bal("4000"),
        refund_liability_kobo: bal("6000"),
        outstanding_payouts_count: pendingPayouts ?? 0,
        reconciliation_exceptions_count: reconExceptions ?? 0,
      },
    });
  });
}
