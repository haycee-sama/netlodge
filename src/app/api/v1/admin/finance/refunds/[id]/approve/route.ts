/**
 * POST /api/v1/admin/finance/refunds/[id]/approve — approve a refund request.
 *
 * Phase 2: now calls the approve_refund_request SECURITY DEFINER RPC
 * (migration 0072) instead of doing a direct table update via the service
 * client. The RPC enforces maker-checker (no self-approval) at the DB
 * layer, matching the payout pattern from 0037.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { refundApproveSchema as approveSchema } from "@/lib/api/route-schemas";
import { getRequestContext } from "@/lib/api/request-context";

export const dynamic = "force-dynamic";

// The refund-approve schema is imported from the single source of truth in
// `@/lib/api/route-schemas`, shared with the OpenAPI registry. This guarantees
// the documented contract and the runtime validation cannot drift apart.
// Re-exported under a stable name so the identity regression test in
// `routes.test.ts` can assert the route uses the exact object reference the
// OpenAPI registry receives.
export { approveSchema as _openapi_refundApproveSchema };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid refund id");
    const { profileId } = await requirePermission("finance.refunds.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:refund:approve`, "mutation"); if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = approveSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const ctx = getRequestContext(request);
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("approve_refund_request", {
      p_refund_id: parsed.data,
      p_reason: p.data.reason,
      p_user_agent: ctx.user_agent,
      p_correlation_id: ctx.correlation_id,
    });

    if (error) {
      const m = error.message || "";
      if (/Cannot approve your own/i.test(m)) return fail("unauthorized", "Cannot approve your own refund request");
      if (/not pending/i.test(m)) return fail("conflict", "Refund is not pending");
      if (/not found/i.test(m)) return fail("not_found", "Refund request not found");
      // L-7 (Batch 4): forward a stable message, not the raw RPC `m`.
      if (/missing permission/i.test(m)) return fail("missing_permission", "Missing permission to approve refunds");
      if (/reason is required/i.test(m)) return fail("validation_failed", "Reason is required");
      return fail("internal_error", "Could not approve refund");
    }

    return ok({ refund_id: data, status: "approved" });
  });
}
