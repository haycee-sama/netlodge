/** POST /api/v1/admin/finance/refunds/[id]/approve — approve a refund request. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid refund id");
    const { profileId } = await requirePermission("finance.refunds.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:refund:approve`, "mutation"); if (rl) return rl;
    const svc: any = serviceClient();
    const { data: refund } = await svc.from("refunds").select("status, booking_id").eq("id", parsed.data).maybeSingle();
    if (!refund) return fail("not_found", "Refund not found");
    if (refund.status !== "pending") return fail("conflict", "Refund is not pending");
    const { error } = await svc.from("refunds")
      .update({ status: "approved", approved_by: profileId, approved_at: new Date().toISOString() })
      .eq("id", parsed.data);
    if (error) return fail("internal_error", "Could not approve refund");
    return ok({ approved: true });
  });
}
