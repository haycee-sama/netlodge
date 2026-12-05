import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";
const decisionSchema = z.object({ reason: z.string().min(1).max(1000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async (logger) => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requirePermission("verification.students.approve");
    const rl = await enforceRateLimit(`${profileId}:admin:verif:approve`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = decisionSchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Reason required", { details: parsedBody.error.issues });
    const supabase = await createTypedClient();
    const { data: caseData } = await supabase.from("verification_cases").select("id, entity_user_id, status, entity_type").eq("id", parsed.data).maybeSingle();
    if (!caseData) return fail("not_found", "Case not found");
    if (caseData.entity_user_id === profileId) return fail("unauthorized", "Cannot review your own case");
    // GAP-F3: approval requires `under_review`. A freshly-submitted case is
    // `pending` and must first be moved to `under_review` via the dedicated
    // start-review action (POST .../start-review). The DB state-machine trigger
    // (migration 0103) only permits `under_review -> approved`, so approving a
    // `pending` case would be rejected at the DB layer; we fail fast here with a
    // stable conflict instead. Approved/rejected/expired cases cannot be
    // re-approved.
    if (caseData.status !== "under_review") return fail("conflict", `Case status is '${caseData.status}'`);
    const svc = serviceClient();
    const { error: decErr } = await svc.from("verification_decisions").insert({ verification_case_id: parsed.data, decision: "approved", decided_by: profileId, reason: parsedBody.data.reason, decided_at: new Date().toISOString() });
    if (decErr) { if (decErr.code === "23505") return fail("conflict", "Decision already exists"); return fail("internal_error", "Decision failed"); }
    // M-A4: the case-status + profile-status updates are the business-state
    // writes that bring the derived state into line with the recorded decision.
    // If the decision insert succeeds but these updates fail, the case is left
    // in an inconsistent state (decision recorded, status stale). Previously
    // these calls discarded their errors. The decision insert is
    // non-idempotent (23505 on retry), so we do NOT repeat it; we surface the
    // sync failure loudly with a stable code so it can be reconciled. No raw
    // message is leaked.
    const { error: caseErr } = await svc.from("verification_cases").update({ status: "approved", reviewed_by: profileId, reviewed_at: new Date().toISOString(), decision_notes: parsedBody.data.reason }).eq("id", parsed.data);
    if (caseErr) {
      logger.error("[verif/approve] case-status update failed", { code: caseErr.code, message: caseErr.message, caseId: parsed.data, profileId });
      return fail("internal_error", "Decision recorded but the case status could not be updated; the case is in an inconsistent state and must be reconciled");
    }
    if (caseData.entity_user_id && caseData.entity_type !== "property") {
      const tbl = caseData.entity_type === "student" ? "student_profiles" : caseData.entity_type === "landlord" ? "landlord_profiles" : "agent_profiles";
      const { error: profErr } = await svc.from(tbl).update({ verification_status: "approved", verified_at: new Date().toISOString() }).eq("user_id", caseData.entity_user_id);
      if (profErr) {
        logger.error("[verif/approve] profile-status update failed", { code: profErr.code, message: profErr.message, caseId: parsed.data, entityType: caseData.entity_type, profileId });
        return fail("internal_error", "Decision recorded and case updated but the profile verification status could not be synced; the case is in an inconsistent state and must be reconciled");
      }
    }
    // GAP-F3 FINAL §3: the audit event is a REQUIRED outcome of approval, not
    // a best-effort side effect. Previously this call did
    // `await svc.rpc("log_audit_event", {...})` with no error check, which
    // silently swallowed a PGRST203 overload-ambiguity error (two overloads of
    // log_audit_event were deployed) and returned HTTP 200 with NO audit row
    // written. That let the endpoint report success while losing the required
    // audit trail. Migration 0114 removes the ambiguity at the DB layer; this
    // route additionally checks the RPC result and fails loudly (stable
    // internal_error, no raw message leaked) if the audit row cannot be
    // written, so the defect cannot recur silently.
    const { error: auditErr } = await svc.rpc("log_audit_event", {
      p_action: "verification.approved",
      p_resource_type: "verification_case",
      p_resource_id: parsed.data,
      p_severity: "info",
      p_actor_user_id: profileId,
    });
    if (auditErr) return fail("internal_error", "Approval succeeded but the audit event could not be recorded; the case has not been reported as approved");
    return ok({ decided: true, decision: "approved", status: "approved" });
  });
}
