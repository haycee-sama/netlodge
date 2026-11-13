/**
 * POST /api/v1/admin/finance/refunds/[id]/approve — approve a refund request.
 *
 * Maker-checker pattern: fetches the refund's requester and rejects if the
 * approver is the same person (prevents self-approval). Also requires a
 * reason and writes an audit event inside the same logical operation.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const approveSchema = z.object({ reason: z.string().min(1).max(1000) }).strict();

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

    const svc = serviceClient();

    // Fetch refund with requester identity for self-approval check
    const { data: refund, error: fetchErr } = await svc
      .from("refunds")
      .select("status, booking_id, requested_by")
      .eq("id", parsed.data)
      .maybeSingle();

    if (fetchErr || !refund) return fail("not_found", "Refund not found");
    if (refund.status !== "pending") return fail("conflict", "Refund is not pending");

    // Maker-checker: prevent self-approval
    if (refund.requested_by && refund.requested_by === profileId) {
      return fail("unauthorized", "Cannot approve your own refund request");
    }

    const now = new Date().toISOString();
    const { error: updateErr } = await svc.from("refunds")
      .update({
        status: "approved",
        approved_by: profileId,
        approved_at: now,
        decision_reason: p.data.reason,
      })
      .eq("id", parsed.data)
      .eq("status", "pending"); // belt-and-braces

    if (updateErr) return fail("internal_error", "Could not approve refund");

    // Audit the decision
    await svc.rpc("log_audit_event", {
      p_action: "refund.approved",
      p_resource_type: "refund",
      p_resource_id: parsed.data,
      p_severity: "warning",
      p_actor_user_id: profileId,
    });

    return ok({ approved: true });
  });
}
