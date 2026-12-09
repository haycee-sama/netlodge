/** POST /api/v1/student/documents — upload verification document metadata. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const docSchema = z.object({
  verification_case_id: z.string().uuid(),
  evidence_type: z.enum(["identity", "address", "student_id"]),
  storage_path: z.string().min(1).max(500),
  file_name: z.string().min(1).max(255),
  content_type: z.string().min(1).max(100),
  size_bytes: z.number().int().positive().max(10485760),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.verification.submit");
    const rl = await enforceRateLimit(`${profileId}:student:doc:upload`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = docSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    // Verify the case belongs to the student
    const { data: caseRow, error: caseError } = await supabase
      .from("verification_cases")
      .select("id, entity_user_id, entity_type, status")
      .eq("id", p.data.verification_case_id)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not load verification case");
    if (!caseRow) return fail("not_found", "Verification case not found");
    if (caseRow.entity_user_id !== profileId || caseRow.entity_type !== "student") return fail("not_found", "Verification case not available");
    if (!["not_submitted", "resubmission_required"].includes(caseRow.status)) return fail("conflict", "Documents can only be added to a draft or correction-requested case");

    const svc = serviceClient();
    const { data, error } = await svc
      .from("verification_documents")
      .insert({
        verification_case_id: p.data.verification_case_id,
        evidence_type: p.data.evidence_type as never,
        storage_path: p.data.storage_path,
        uploaded_by: profileId,
      })
      .select("id")
      .single();
    if (error) return fail("internal_error", "Could not register document");
    return ok({ document_id: data.id });
  });
}
