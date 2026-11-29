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
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.finance.read_all");
    // API-1C Batch 3: expensive_read tier (10/min, fail-open). This route runs
    // 5+ aggregate queries (full ledger scan + bookings + payments + 2 counts);
    // a tighter ceiling than the standard 60/min read bucket protects against
    // compute/DB-cost abuse. Fail-open so a Redis outage does not take the
    // finance dashboard offline.
    const rl = await enforceRateLimit(`${profileId}:admin:finance:overview`, "expensive_read"); if (rl) return rl;

    const svc = serviceClient();

    // Per-account ledger balances
    const { data: ledgerData } = await svc
      .from("financial_ledger_entries")
      .select("account_code, debit_kobo, credit_kobo");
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
    const { data: bookings } = await svc
      .from("booking_cost_breakdowns")
      .select("total_kobo")
      .in("booking_id", (
        await svc.from("bookings").select("id").in("status", ["confirmed", "checked_in", "occupied", "checked_out", "completed"])
      ).data?.map((b: { id: string }) => b.id) ?? []);
    const grossBookingValue = (bookings ?? []).reduce((s, b) => s + Number(b.total_kobo), 0);

    // Cash received (successful payments)
    const { data: payments } = await svc
      .from("payment_attempts")
      .select("amount_kobo")
      .eq("status", "success");
    const cashReceived = (payments ?? []).reduce((s, p) => s + Number(p.amount_kobo), 0);

    // Outstanding payouts
    const { count: pendingPayouts } = await svc
      .from("payout_requests")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending");

    // Reconciliation exceptions
    const { count: reconExceptions } = await svc
      .from("payment_attempts")
      .select("*", { count: "exact", head: true })
      .neq("reconciliation_status", "ok");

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
