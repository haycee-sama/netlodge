import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/verification/cases/[id] — reviewer case detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requirePermissionAnyOf(
      "verification.students.read",
      "verification.landlords.read",
      "verification.agents.read",
      "verification.properties.read",
    );
    const rl = await enforceRateLimit(`${profileId}:admin:verif:case:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data: caseData, error: caseError } = await supabase
      .from("verification_cases")
      .select("id, entity_type, entity_user_id, entity_property_id, status, submitted_at, reviewed_at, decision_notes, created_at")
      .eq("id", parsed.data)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not load verification case");
    if (!caseData) return fail("not_found", "Case not found");
    // RLS on verification_cases ensures the caller can read this entity type.
    // Fail closed if related evidence/history cannot be loaded; never present
    // a partial case as if it had no documents or decisions.
    const [{ data: docs, error: docsError }, { data: decisions, error: decisionsError }, { data: documentDecisions, error: documentDecisionsError }] = await Promise.all([
      supabase
        .from("verification_documents")
        .select("id, evidence_type, storage_path, uploaded_by, created_at, review_status, review_reason, reviewed_by, reviewed_at")
        .eq("verification_case_id", parsed.data)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false }),
      supabase
        .from("verification_decisions")
        .select("decision, reason, decided_by, decided_at")
        .eq("verification_case_id", parsed.data)
        .order("decided_at", { ascending: false }),
      supabase
        .from("verification_document_decisions")
        .select("verification_document_id, decision, reason, decided_by, decided_at")
        .eq("verification_case_id", parsed.data)
        .order("decided_at", { ascending: false }),
    ]);
    if (docsError) return fail("internal_error", "Could not load verification evidence");
    if (decisionsError) return fail("internal_error", "Could not load verification decision history");
    if (documentDecisionsError) return fail("internal_error", "Could not load document decision history");

    // Case visibility is established above through the caller's RLS-scoped
    // query. Resolve only this applicant and the reviewers already present in
    // this authorized case's decision history; do not grant profile browsing.
    const svc = serviceClient();
    const [{ data: assignment, error: assignmentError }, { data: assignmentHistory, error: assignmentHistoryError }] = await Promise.all([
      svc.from("verification_case_assignments").select("verification_case_id, reviewer_id, assigned_by, assigned_at, updated_at").eq("verification_case_id", parsed.data).maybeSingle(),
      svc.from("verification_case_assignment_history").select("id, previous_reviewer_id, new_reviewer_id, changed_by, action, note, created_at").eq("verification_case_id", parsed.data).order("created_at", { ascending: false }),
    ]);
    if (assignmentError || assignmentHistoryError) return fail("internal_error", "Could not load reviewer ownership");
    const profileIds = [...new Set([
      ...(caseData.entity_user_id ? [caseData.entity_user_id] : []),
      ...(decisions ?? []).map((d) => d.decided_by),
      ...(documentDecisions ?? []).map((d) => d.decided_by),
      ...(assignment ? [assignment.reviewer_id, assignment.assigned_by] : []),
      ...(assignmentHistory ?? []).flatMap((item) => [item.previous_reviewer_id, item.new_reviewer_id, item.changed_by]),
    ].filter(Boolean) as string[])];
    const profileMap: Record<string, { email: string; name: string }> = {};
    if (profileIds.length > 0) {
      const { data: profiles, error: profileError } = await svc
        .from("profiles")
        .select("id, email, first_name, last_name")
        .in("id", profileIds);
      if (profileError) return fail("internal_error", "Could not load verification participant details");
      for (const profile of profiles ?? []) {
        profileMap[profile.id] = {
          email: profile.email,
          name: `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim(),
        };
      }
    }
    const applicant = caseData.entity_user_id ? profileMap[caseData.entity_user_id] ?? null : null;

    let property: { name: string; address: string | null } | null = null;
    if (caseData.entity_property_id) {
      const { data: propertyData, error: propertyError } = await svc
        .from("properties")
        .select("name, address")
        .eq("id", caseData.entity_property_id)
        .maybeSingle();
      if (propertyError) return fail("internal_error", "Could not load verification property");
      if (propertyData) property = { name: propertyData.name, address: propertyData.address };
    }

    return ok({
      ...caseData,
      applicant,
      property,
      assignment: assignment ? {
        reviewer_id: assignment.reviewer_id,
        assigned_at: assignment.assigned_at,
        assigned_by: profileMap[assignment.assigned_by] ?? null,
        reviewer: profileMap[assignment.reviewer_id] ?? null,
      } : null,
      assignment_history: (assignmentHistory ?? []).map((item) => ({
        id: item.id,
        action: item.action,
        note: item.note,
        created_at: item.created_at,
        previous_reviewer: item.previous_reviewer_id ? profileMap[item.previous_reviewer_id] ?? null : null,
        new_reviewer: item.new_reviewer_id ? profileMap[item.new_reviewer_id] ?? null : null,
        changed_by: profileMap[item.changed_by] ?? null,
      })),
      documents: (docs ?? []).map((doc) => ({
        ...doc,
        review_history: (documentDecisions ?? [])
          .filter((decision) => decision.verification_document_id === doc.id)
          .map((decision) => ({
            decision: decision.decision,
            reason: decision.reason,
            decided_at: decision.decided_at,
            reviewer: profileMap[decision.decided_by]?.email ?? null,
          })),
      })),
      decisions: (decisions ?? []).map((d) => ({
        decision: d.decision, reason: d.reason, decided_at: d.decided_at,
        reviewer: d.decided_by ? profileMap[d.decided_by]?.email ?? null : null,
      })),
    });
  });
}
