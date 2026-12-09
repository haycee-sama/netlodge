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
      .select(`*, bookings(*, booking_cost_breakdowns(*), booking_financial_allocations(*))`)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error || !payment) {
      // Try as a booking id
      const { data: booking, error: be } = await supabase
        .from("bookings")
        .select(`*, payment_attempts(*), booking_cost_breakdowns(*), booking_financial_allocations(*)`)
        .eq("id", parsed.data)
        .maybeSingle();
      if (be || !booking) return fail("not_found", "Transaction not available");
      // Get ledger entries for this booking
      const svc = serviceClient();
      const { data: ledgerEntries, error: ledgerError } = await svc
        .from("financial_ledger_entries")
        .select(`*`)
        .eq("booking_id", parsed.data)
        .order("created_at", { ascending: true });
      if (ledgerError) return fail("internal_error", "Could not load booking ledger entries");
      return ok({ type: "booking", booking, ledger_entries: ledgerEntries ?? [] });
    }

    // Get ledger entries linked to this payment attempt
    const svc = serviceClient();
    const { data: ledgerEntries, error: ledgerError } = await svc
      .from("financial_ledger_entries")
      .select(`*`)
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
