import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/admin/verification/cases/[id]/start-review
 * ===========================================================================
 * GAP-F3: the missing `pending -> under_review` transition.
 *
 * The DB state machine (migration 0103, trigger
 * `verification_cases_guard_status_transition`) permits `pending ->
 * under_review` and `under_review -> approved`, but until this route existed no
 * application path performed the first transition. The approve route therefore
 * could not move a freshly-submitted `pending` case to `approved` (the trigger
 * rejects `pending -> approved`).
 *
 * This route is the authorized officer action that begins review. It:
 *   - Requires the `verification.students.approve` permission (same gate as
 *     approve/reject — only `verification_officer` holds it; seeded in
 *     migration 0010). Staff-only; no client-supplied identity is trusted.
 *   - Loads the case via the user-scoped (RLS-bound) client.
 *   - Blocks self-review (defense-in-depth, mirrors approve/reject).
 *   - Rejects any case not in `pending` with a stable `conflict` error — so an
 *     already-approved/rejected/expired case cannot re-enter review.
 *   - Performs a CONDITIONAL update: `UPDATE ... WHERE id = ? AND status =
 *     'pending'`. The row-level `status = 'pending'` predicate makes the
 *     transition atomic against concurrent requests: if another officer (or the
 *     same officer re-clicking) already moved the case, this update matches
 *     zero rows and we return a safe `conflict` instead of overwriting the
 *     newer state. The DB trigger additionally enforces the legal transition.
 *   - Records the actor (`reviewed_by`) and timestamp (`reviewed_at`) on the
 *     case row, and the auto `updated_at` trigger fires.
 *
 * Audit limitation (documented, not bypassed): the `audit_event_type` enum
 * (migration 0019) defines only `verification.submitted`, `verification.approved`,
 * `verification.rejected` — there is no `verification.review_started` value,
 * and this task is not authorized to add one via migration. Reusing an
 * existing action would corrupt the audit trail with a semantically wrong
 * label. We therefore do NOT emit a `log_audit_event` call here; the transition
 * is instead recorded structurally on `verification_cases` (status, reviewed_by,
 * reviewed_at, updated_at). A separately-authorized migration adding
 * `verification.review_started` to the enum is recommended so this action can
 * emit a dedicated audit event.
 *
 * No body is required. The route is idempotent at the outcome level: calling it
 * on a case already in `under_review` returns a safe `conflict` (no state
 * change), so a duplicate/retry cannot corrupt state.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");

    // Authorization: staff-only, same permission as approve/reject. Identity is
    // derived from the authenticated session; nothing client-supplied is trusted.
    const { profileId } = await requirePermission("verification.students.approve");
    const rl = await enforceRateLimit(`${profileId}:admin:verif:start-review`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: caseData } = await supabase
      .from("verification_cases")
      .select("id, entity_user_id, status, entity_type")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!caseData) return fail("not_found", "Case not found");

    // Self-review block (defense-in-depth, mirrors approve/reject).
    if (caseData.entity_user_id === profileId) {
      return fail("unauthorized", "Cannot review your own case");
    }

    // Only `pending` may enter review. Already-under-review returns a safe
    // conflict (idempotent outcome); approved/rejected/resubmission_required/
    // expired/not_submitted cannot re-enter.
    if (caseData.status !== "pending") {
      return fail("conflict", `Case status is '${caseData.status}'`);
    }

    // Conditional transition: the WHERE status = 'pending' predicate makes this
    // safe against concurrent requests. If a concurrent call already moved the
    // case, this matches zero rows and we return a safe conflict. The DB trigger
    // `verification_cases_guard_status_transition` validates `pending ->
    // under_review` as defense-in-depth.
    const svc = serviceClient();
    const { data: updated, error: updErr } = await svc
      .from("verification_cases")
      .update({
        status: "under_review",
        reviewed_by: profileId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", parsed.data)
      .eq("status", "pending")
      .select("id, status")
      .maybeSingle();

    if (updErr) {
      // The state-machine trigger raises P0001 on an illegal transition; that
      // should not happen here (we pre-checked status), but if it does, surface
      // a stable conflict. Never leak raw SQL message/hint/details.
      if (updErr.code === "P0001") return fail("conflict", "Case cannot enter review");
      return fail("internal_error", "Review start failed");
    }

    // Zero rows matched => a concurrent request already moved the case. Return a
    // safe conflict reflecting the current state rather than overwriting it.
    if (!updated) {
      const { data: current } = await supabase
        .from("verification_cases")
        .select("status")
        .eq("id", parsed.data)
        .maybeSingle();
      return fail("conflict", `Case status is '${current?.status ?? "unknown"}'`);
    }

    return ok({ started: true, status: "under_review" });
  });
}
