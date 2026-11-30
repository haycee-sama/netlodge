/** POST /api/v1/admin/finance/payouts/[id]/approve — maker-checker approval. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { getRequestContext } from "@/lib/api/request-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid payout id");
    const { profileId } = await requirePermission("finance.payout.review");
    const rl = await enforceRateLimit(`${profileId}:admin:payout:approve`, "mutation"); if (rl) return rl;
    const ctx = getRequestContext(request);
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("approve_payout_request", {
      p_payout_id: parsed.data,
      p_user_agent: ctx.user_agent,
      p_correlation_id: ctx.correlation_id,
    });
    if (error) {
      const m = error.message || "";
      if (/Cannot approve your own/i.test(m)) return fail("unauthorized", "Cannot approve your own payout request");
      if (/not pending/i.test(m)) return fail("conflict", "Payout is not pending");
      // L-7 (Batch 4): forward a stable message, not the raw RPC `m`.
      if (/missing permission/i.test(m)) return fail("missing_permission", "Missing permission to approve payouts");
      return fail("internal_error", "Approval failed");
    }
    return ok({ payout_id: data, status: "approved" });
  });
}
