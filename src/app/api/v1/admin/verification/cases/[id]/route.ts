import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/verification/cases/[id] — reviewer case detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async (logger) => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requirePermission("verification.students.read");
    const rl = await enforceRateLimit(`${profileId}:admin:verif:case:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // M-X4 (Batch 4): all three sub-queries' errors must be checked. Previously
    // a DB error on any of them was silently swallowed (docs/decisions → []),
    // masking a real failure as an incomplete case detail.
    const { data: caseData, error: caseErr } = await supabase
      .from("verification_cases")
      .select("id, entity_type, entity_user_id, status, submitted_at, reviewed_at, decision_notes, created_at")
      .eq("id", parsed.data)
      .maybeSingle();
    if (caseErr) {
      logger.error("[admin/verification/cases/[id]] case lookup failed", { code: caseErr.code, message: caseErr.message, caseId: parsed.data, profileId });
      return fail("internal_error", "Lookup failed");
    }
    if (!caseData) return fail("not_found", "Case not found");
    // Documents metadata (RLS: officer can read via verification.documents.read)
    const { data: docs, error: docsErr } = await supabase
      .from("verification_documents")
      .select("id, evidence_type, storage_path, uploaded_by, created_at")
      .eq("verification_case_id", parsed.data);
    if (docsErr) {
      logger.error("[admin/verification/cases/[id]] documents lookup failed", { code: docsErr.code, message: docsErr.message, caseId: parsed.data, profileId });
      return fail("internal_error", "Lookup failed");
    }
    // Decision history
    const { data: decisions, error: decErr } = await supabase
      .from("verification_decisions")
      .select("decision, reason, decided_by, decided_at, profiles!verification_decisions_decided_by_fkey(email)")
      .eq("verification_case_id", parsed.data)
      .order("decided_at", { ascending: false });
    if (decErr) {
      logger.error("[admin/verification/cases/[id]] decisions lookup failed", { code: decErr.code, message: decErr.message, caseId: parsed.data, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok({
      ...caseData,
      documents: docs ?? [],
      decisions: (decisions ?? []).map((d) => ({
        decision: d.decision, reason: d.reason, decided_at: d.decided_at,
        reviewer: (d as { profiles?: { email?: string } }).profiles?.email ?? null,
      })),
    });
  });
}
