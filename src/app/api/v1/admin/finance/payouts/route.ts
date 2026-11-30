/**
 * GET /api/v1/admin/finance/payouts — list all payout requests (admin).
 * POST approve/reject handled by sub-routes.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";
const q = z.object({
  status: z.enum(["pending", "approved", "rejected", "cancelled", "executed"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

// L-6 (Batch 5): explicit column list instead of `select("*")`. The wildcard
// exposed 4 internal columns the route's only consumer (admin/finance/payouts
// page) never reads: cancellation_reason, currency, ledger_transaction_id,
// updated_at. Every field the frontend renders is preserved (id, amount_kobo,
// status, party_type, bank_account_ref, notes, created_at, reviewed_at,
// reviewed_by, request_user_id, rejection_reason). Envelope, ordering,
// pagination, the status filter, and the `{count:"exact"}` meta are unchanged.
const PAYOUT_COLUMNS =
  "id, amount_kobo, status, party_type, bank_account_ref, notes, created_at, reviewed_at, reviewed_by, request_user_id, rejection_reason";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.payout.review");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:payouts`, "read"); if (rl) return rl;
    const p = q.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    // M-S7: an invalid query must be rejected (400), not silently reported as
    // an empty success.
    if (!p.success) return fail("validation_failed", "Invalid query parameters", { details: p.error.flatten().fieldErrors });
    const supabase = await createTypedClient();
    const from = (p.data.page - 1) * p.data.per_page;
    let query = supabase.from("payout_requests").select(PAYOUT_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + p.data.per_page - 1);
    if (p.data.status) query = query.eq("status", p.data.status);
    const { data, error, count } = await query;
    // M-S3-class: a DB error on the payouts list must NOT be reported as empty.
    if (error) {
      console.error("[admin/finance/payouts] list query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page: p.data.page, perPage: p.data.per_page, total: count ?? 0 } });
  });
}
