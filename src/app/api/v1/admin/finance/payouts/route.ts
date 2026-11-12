/**
 * GET /api/v1/admin/finance/payouts — list all payout requests (admin).
 * POST approve/reject handled by sub-routes.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";
const q = z.object({
  status: z.enum(["pending", "approved", "rejected", "cancelled", "executed"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.payout.review");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:payouts`, "read"); if (rl) return rl;
    const p = q.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!p.success) return ok([], { pagination: { page: 1, perPage: 20, total: 0 } });
    const supabase = await createTypedClient();
    const from = (p.data.page - 1) * p.data.per_page;
    let query = supabase.from("payout_requests").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + p.data.per_page - 1);
    if (p.data.status) query = query.eq("status", p.data.status);
    const { data, error, count } = await query;
    if (error) return ok([], { pagination: { page: p.data.page, perPage: p.data.per_page, total: 0 } });
    return ok(data ?? [], { pagination: { page: p.data.page, perPage: p.data.per_page, total: count ?? 0 } });
  });
}
