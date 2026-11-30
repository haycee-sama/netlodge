/**
 * POST /api/v1/admin/finance/reconciliation/[id]/resolve — mark a payment
 * reconciliation exception as reviewed/resolved.
 * ===========================================================================
 * Phase 4: the existing GET /api/v1/admin/finance/reconciliation route
 * detects discrepancies (unallocated bookings, payment exceptions, payout
 * reviews) but there was no way to mark them resolved. Finance admins
 * had to investigate but couldn't record their resolution through the API.
 *
 * This endpoint:
 *   1. Requires finance.transactions.reconcile permission (added in
 *      Phase 3 migration 0073).
 *   2. Accepts body: { note: string (required, min 10 chars),
 *                      mark_resolved?: boolean (default true) }
 *   3. Updates payment_attempts.reconciliation_notes with the note.
 *      If mark_resolved=true, also sets reconciliation_status='ok'.
 *   4. Writes an audit log entry via log_audit_event.
 *
 * The `id` path param is the payment_attempt_id.
 *
 * Uses serviceClient() because payment_attempts has no UPDATE policy
 * for authenticated — only service_role can update financial records
 * (migration 0039 revoked DML from authenticated on financial tables).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClientUntyped } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const resolveSchema = z.object({
  note: z.string().min(10).max(2000),
  mark_resolved: z.boolean().default(true),
}).strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid payment attempt id");
    const { profileId } = await requirePermission("finance.transactions.reconcile");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:recon:resolve`, "mutation"); if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = resolveSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const svc = serviceClientUntyped();

    // Verify the payment attempt exists and has a reconciliation issue
    const { data: attempt } = await svc
      .from("payment_attempts")
      .select("id, reference, reconciliation_status, reconciliation_notes")
      .eq("id", parsed.data)
      .maybeSingle();

    if (!attempt) return fail("not_found", "Payment attempt not found");
    if (attempt.reconciliation_status === "ok" && p.data.mark_resolved) {
      return fail("conflict", "Payment attempt has no reconciliation exception to resolve");
    }

    // Update reconciliation notes + optionally mark as resolved
    const update: any = {
      reconciliation_notes: p.data.note,
    };
    if (p.data.mark_resolved) {
      update.reconciliation_status = "ok";
    }

    const { error: updateErr } = await svc
      .from("payment_attempts")
      .update(update)
      .eq("id", parsed.data);

    if (updateErr) return fail("internal_error", "Could not update reconciliation record");

    // Audit log.
    // M-A3: the audit event is a REQUIRED outcome of marking a reconciliation
    // exception resolved (same defect class GAP-F3 fixed in verification
    // approve/reject). Previously this call discarded the RPC result, so a
    // failed audit write was silently lost while the endpoint returned 200.
    // The reconciliation update IS durable; we do NOT repeat it. Surface the
    // audit failure loudly with a stable code so the missing trail is
    // observable. No raw RPC message is leaked.
    //
    // Also fixes a latent arg-name bug: the previous call passed `p_new_value`,
    // which is NOT a parameter of log_audit_event (the RPC signature uses
    // `p_metadata`). PostgREST would ignore the unknown arg, so the audit row
    // would have been written with an empty metadata payload even when the
    // call succeeded. Use the correct `p_metadata` parameter.
    const { error: auditErr } = await svc.rpc("log_audit_event", {
      p_action: "finance.reconciliation_resolved",
      p_resource_type: "payment_attempt",
      p_resource_id: parsed.data,
      p_severity: "info",
      p_actor_user_id: profileId,
      p_metadata: {
        note: p.data.note,
        mark_resolved: p.data.mark_resolved,
        previous_status: attempt.reconciliation_status,
      } as any,
    });
    if (auditErr) {
      console.error("[admin/finance/reconciliation/[id]/resolve] audit write failed", { code: auditErr.code, message: auditErr.message, attemptId: parsed.data, profileId });
      return fail("internal_error", "Reconciliation updated but the audit event could not be recorded; the change has not been reported as audited");
    }

    return ok({
      payment_attempt_id: parsed.data,
      resolved: p.data.mark_resolved,
      note: p.data.note,
    });
  });
}
