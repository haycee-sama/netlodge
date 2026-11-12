import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/verification/cases/[id] — reviewer case detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requirePermission("verification.students.read");
    const rl = await enforceRateLimit(`${profileId}:admin:verif:case:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data: caseData } = await supabase
      .from("verification_cases")
      .select("id, entity_type, entity_user_id, status, submitted_at, reviewed_at, decision_notes, created_at")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!caseData) return fail("not_found", "Case not found");
    // Documents metadata (RLS: officer can read via verification.documents.read)
    const { data: docs } = await supabase
      .from("verification_documents")
      .select("id, evidence_type, storage_path, uploaded_by, created_at")
      .eq("verification_case_id", parsed.data);
    // Decision history
    const { data: decisions } = await supabase
      .from("verification_decisions")
      .select("decision, reason, decided_by, decided_at, profiles!verification_decisions_decided_by_fkey(email)")
      .eq("verification_case_id", parsed.data)
      .order("decided_at", { ascending: false });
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
