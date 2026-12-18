/** GET /api/v1/admin/finance/ledger — full ledger (admin). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";
const q = z.object({ page: z.coerce.number().int().min(1).default(1), per_page: z.coerce.number().int().min(1).max(100).default(50) }).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("finance.ledger.read");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:ledger`, "read"); if (rl) return rl;
    const p = q.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!p.success) return fail("validation_failed", "Invalid ledger pagination", { details: p.error.issues });
    const supabase = await createTypedClient();
    const from = (p.data.page - 1) * p.data.per_page;
    const { data, error, count } = await supabase
      .from("financial_ledger_entries").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(from, from + p.data.per_page - 1);
    if (error) return fail("internal_error", "Could not load financial ledger");
    return ok(data ?? [], { pagination: { page: p.data.page, perPage: p.data.per_page, total: count ?? 0 } });
  });
}
