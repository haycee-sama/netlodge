import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";
const correctionSchema = z.object({ reason: z.string().min(1).max(1000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async (logger) => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requirePermission("verification.students.review");
    const rl = await enforceRateLimit(`${profileId}:admin:verif:correct`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = correctionSchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Reason required", { details: parsedBody.error.issues });
    const supabase = await createTypedClient();
    const { data: caseData } = await supabase.from("verification_cases").select("id, entity_user_id, status, entity_type").eq("id", parsed.data).maybeSingle();
    if (!caseData) return fail("not_found", "Case not found");
    if (caseData.entity_user_id === profileId) return fail("unauthorized", "Cannot review your own case");
    // M-A4 (Batch 3.1): the DB state machine (migration 0103,
    // verification_cases_guard_status_transition) only permits
    // `under_review -> resubmission_required`. The previous guard accepted
    // `pending` too, which let the decision insert succeed while the
    // subsequent verification_cases.update failed the trigger — leaving the
    // case with a recorded decision but a stale `pending` status (the exact
    // M-A4 defect). Requesting correction on a `pending` case is now a stable
    // conflict at the route boundary, BEFORE any decision row is written,
    // matching the approve route's `under_review` requirement. No decision is
    // inserted for an invalid transition.
    if (caseData.status !== "under_review") {
      if (caseData.status === "pending") {
        return fail("conflict", "Case must be under review before correction can be requested. Start review first.");
      }
      return fail("conflict", `Case status is '${caseData.status}'`);
    }
    const svc = serviceClient();
    const { error: decErr } = await svc.from("verification_decisions").insert({ verification_case_id: parsed.data, decision: "resubmission_required", decided_by: profileId, reason: parsedBody.data.reason, decided_at: new Date().toISOString() });
    if (decErr) { if (decErr.code === "23505") return fail("conflict", "Decision already exists"); return fail("internal_error", "Decision failed"); }
    // M-A4: see approve/route.ts for the consistency rationale. The case-status
    // + profile-status updates must succeed for the correction request to be
    // consistent; surface a sync failure loudly (decision insert is
    // non-idempotent).
    const { error: caseErr } = await svc.from("verification_cases").update({ status: "resubmission_required", reviewed_by: profileId, reviewed_at: new Date().toISOString(), decision_notes: parsedBody.data.reason }).eq("id", parsed.data);
    if (caseErr) {
      logger.error("[verif/request-correction] case-status update failed", { code: caseErr.code, message: caseErr.message, caseId: parsed.data, profileId });
      return fail("internal_error", "Decision recorded but the case status could not be updated; the case is in an inconsistent state and must be reconciled");
    }
    if (caseData.entity_user_id && caseData.entity_type !== "property") {
      const tbl = caseData.entity_type === "student" ? "student_profiles" : caseData.entity_type === "landlord" ? "landlord_profiles" : "agent_profiles";
      const { error: profErr } = await svc.from(tbl).update({ verification_status: "resubmission_required" }).eq("user_id", caseData.entity_user_id);
      if (profErr) {
        logger.error("[verif/request-correction] profile-status update failed", { code: profErr.code, message: profErr.message, caseId: parsed.data, entityType: caseData.entity_type, profileId });
        return fail("internal_error", "Decision recorded and case updated but the profile verification status could not be synced; the case is in an inconsistent state and must be reconciled");
      }
    }
    // GAP-F3 FINAL §3: check the audit RPC result so the endpoint can never
    // report success while silently losing the required audit event (the same
    // PGRST203 overload-ambiguity defect that affected approve; fixed at the DB
    // layer by migration 0114, and here by surfacing the error).
    const { error: auditErr } = await svc.rpc("log_audit_event", { p_action: "verification.rejected", p_resource_type: "verification_case", p_resource_id: parsed.data, p_severity: "info", p_actor_user_id: profileId });
    if (auditErr) return fail("internal_error", "Correction request succeeded but the audit event could not be recorded; the case has not been reported as resubmission_required");
    return ok({ decided: true, decision: "resubmission_required", status: "resubmission_required" });
  });
}
