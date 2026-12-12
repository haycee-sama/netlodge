/**
 * GET /api/v1/admin/finance/payouts — list all payout requests (admin).
 * POST approve/reject handled by sub-routes.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";
const q = z.object({
  status: z.enum(["pending", "approved", "rejected", "cancelled", "executed"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.payouts.read");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:payouts`, "read"); if (rl) return rl;
    const p = q.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!p.success) return fail("validation_failed", "Invalid payout filters", { details: p.error.issues });
    const supabase = await createTypedClient();
    const from = (p.data.page - 1) * p.data.per_page;
    let query = supabase.from("payout_requests").select("id,request_user_id,party_type,amount_kobo,currency,status,bank_account_ref,notes,created_at,reviewed_at,reviewed_by,rejection_reason,cancellation_reason,transfer_status,transfer_error,executed_at", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + p.data.per_page - 1);
    if (p.data.status) query = query.eq("status", p.data.status);
    const { data, error, count } = await query;
    if (error) return fail("internal_error", "Could not load payout requests");
    const rows = data ?? [];
    const bankIds = rows.map(row => row.bank_account_ref).filter((value): value is string => !!value && /^[0-9a-f-]{36}$/i.test(value));
    const bankClient = serviceClient();
    const { data: canReview } = await (bankClient as any).rpc("has_permission", {
      p_user: profileId,
      p_permission: "finance.payouts.approve",
    });
    const { data: bankRows, error: bankError } = bankIds.length
      ? await bankClient.from("bank_accounts")
          .select("id,account_name,account_number,bank_name")
          .in("id", bankIds)
      : { data: [], error: null };
    if (bankError) return fail("internal_error", "Could not load verified payout account details");
    const bankMap = new Map<string, { account_name: string; account_number_masked: string; bank_name: string }>();
    for (const bank of bankRows ?? []) {
      bankMap.set(bank.id, {
        account_name: bank.account_name,
        account_number_masked: bank.account_number.length === 10 ? `••••••${bank.account_number.slice(-4)}` : "••••",
        bank_name: bank.bank_name,
      });
    }
    return ok(rows.map(row => ({
      ...row,
      bank_account: row.bank_account_ref ? bankMap.get(row.bank_account_ref) ?? null : null,
      can_review: canReview === true,
    })), { pagination: { page: p.data.page, perPage: p.data.per_page, total: count ?? 0 } });
  });
}
