import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";
const bodySchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(1000).optional(),
}).strict();

/** POST /api/v1/admin/verification/cases/[id]/documents/[documentId]/decision */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; documentId: string }> },
) {
  return withErrorHandling(async () => {
    const { id, documentId } = await params;
    const caseId = uuidSchema.safeParse(id);
    const docId = uuidSchema.safeParse(documentId);
    if (!caseId.success || !docId.success) return fail("invalid_uuid", "Invalid case or document id");

    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:admin:verification:document-decision`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Choose approve or reject. A rejection must include a clear reason.", {
        details: parsed.error.issues,
      });
    }
    if (parsed.data.decision === "rejected" && (parsed.data.reason?.length ?? 0) < 5) {
      return fail("validation_failed", "Explain what is wrong with this document (at least 5 characters).");
    }

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("decide_verification_document", {
      p_case_id: caseId.data,
      p_document_id: docId.data,
      p_decision: parsed.data.decision,
      p_reason: parsed.data.reason ?? null,
    });
    if (error) {
      if (error.code === "42501") return fail("missing_permission", "You are not authorized to review this document");
      if (error.code === "P0002") return fail("not_found", "Case or document not found");
      if (error.code === "55006") return fail("conflict", error.message);
      if (error.code === "22023") return fail("validation_failed", error.message);
      return fail("internal_error", "Document decision could not be saved");
    }
    return ok({ document: data, decision: parsed.data.decision });
  });
}
