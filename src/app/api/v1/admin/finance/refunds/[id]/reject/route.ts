/** POST /api/v1/admin/finance/refunds/[id]/reject — reject a refund request. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const rejectSchema = z.object({ reason: z.string().min(10).max(1000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid refund id");
    const { profileId } = await requirePermission("finance.refunds.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:refund:reject`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = rejectSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const svc: any = serviceClient();
    const { data: refund } = await svc.from("refunds").select("status").eq("id", parsed.data).maybeSingle();
    if (!refund) return fail("not_found", "Refund not found");
    if (refund.status !== "pending") return fail("conflict", "Refund is not pending");
    const { error } = await svc.from("refunds")
      .update({ status: "rejected", rejected_by: profileId, rejected_at: new Date().toISOString(), rejection_reason: p.data.reason })
      .eq("id", parsed.data);
    if (error) return fail("internal_error", "Could not reject refund");
    return ok({ rejected: true });
  });
}
