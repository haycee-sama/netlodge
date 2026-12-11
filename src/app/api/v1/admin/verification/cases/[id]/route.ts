import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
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
    const { data: caseData } = await supabase
      .from("verification_cases")
      .select("id, entity_type, entity_user_id, entity_property_id, status, submitted_at, reviewed_at, decision_notes, created_at")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!caseData) return fail("not_found", "Case not found");
    // RLS on verification_cases ensures the caller can read this entity type.
    // Fail closed if related evidence/history cannot be loaded; never present
    // a partial case as if it had no documents or decisions.
    const [{ data: docs, error: docsError }, { data: decisions, error: decisionsError }] = await Promise.all([
      supabase
        .from("verification_documents")
        .select("id, evidence_type, storage_path, uploaded_by, created_at")
        .eq("verification_case_id", parsed.data)
        .order("created_at", { ascending: false }),
      supabase
        .from("verification_decisions")
        .select("decision, reason, decided_by, decided_at, profiles!verification_decisions_decided_by_fkey(email)")
        .eq("verification_case_id", parsed.data)
        .order("decided_at", { ascending: false }),
    ]);
    if (docsError) return fail("internal_error", "Could not load verification evidence");
    if (decisionsError) return fail("internal_error", "Could not load verification decision history");

    let applicant: { email: string; name: string } | null = null;
    if (caseData.entity_user_id) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("email, first_name, last_name")
        .eq("id", caseData.entity_user_id)
        .maybeSingle();
      if (profileError) return fail("internal_error", "Could not load verification applicant");
      if (profile) {
        applicant = {
          email: profile.email,
          name: `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim(),
        };
      }
    }

    return ok({
      ...caseData,
      applicant,
      documents: docs ?? [],
      decisions: (decisions ?? []).map((d) => ({
        decision: d.decision, reason: d.reason, decided_at: d.decided_at,
        reviewer: (d as { profiles?: { email?: string } }).profiles?.email ?? null,
      })),
    });
  });
}
