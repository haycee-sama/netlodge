/** POST /api/v1/admin/finance/payouts/[id]/reject — reject a payout request. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { getRequestContext } from "@/lib/api/request-context";
import { z } from "zod";

export const dynamic = "force-dynamic";
const rej = z.object({ reason: z.string().min(1).max(1000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid payout id");
    const { profileId } = await requirePermission("finance.payouts.approve");
    const rl = await enforceRateLimit(`${profileId}:admin:payout:reject`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = rej.safeParse(body);
    if (!p.success) return fail("validation_failed", "Reason is required", { details: p.error.issues });
    const ctx = getRequestContext(request);
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("reject_payout_request", {
      p_payout_id: parsed.data, p_reason: p.data.reason,
      p_user_agent: ctx.user_agent, p_correlation_id: ctx.correlation_id,
    });
    if (error) {
      const m = error.message || "";
      if (/cannot reject your own payout request/i.test(m)) return fail("unauthorized", "You cannot reject your own payout request.");
      if (/not pending/i.test(m)) return fail("conflict", "Payout is not pending");
      if (/missing permission/i.test(m)) return fail("missing_permission", m);
      return fail("internal_error", "Rejection failed");
    }
    return ok({ payout_id: data, status: "rejected" });
  });
}
