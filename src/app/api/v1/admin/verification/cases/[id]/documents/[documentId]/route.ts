import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/verification/cases/[id]/documents/[documentId] — signed download URL for reviewer. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  return withErrorHandling(async () => {
    const { id, documentId } = await params;
    const parsedCase = uuidSchema.safeParse(id);
    const parsedDoc = uuidSchema.safeParse(documentId);
    if (!parsedCase.success || !parsedDoc.success) return fail("invalid_uuid", "Invalid id");
    const { profileId } = await requirePermission("verification.documents.read");
    const rl = await enforceRateLimit(`${profileId}:admin:verif:doc:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Enforce entity-specific case visibility before issuing a storage URL.
    // A generic document-read grant must never bypass case-level RLS.
    const { data: visibleCase, error: caseError } = await supabase
      .from("verification_cases")
      .select("id")
      .eq("id", parsedCase.data)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not verify case access");
    if (!visibleCase) return fail("not_found", "Document not found");

    // Verify document belongs to the visible case.
    const { data: doc, error: docError } = await supabase
      .from("verification_documents")
      .select("storage_path, evidence_type, created_at")
      .eq("id", parsedDoc.data)
      .eq("verification_case_id", parsedCase.data)
      .maybeSingle();
    if (docError) return fail("internal_error", "Could not load verification document");
    if (!doc) return fail("not_found", "Document not found");
    // Generate short-lived signed download URL (60 seconds)
    const svc = serviceClient();
    const { data: signedUrl, error } = await svc.storage
      .from("verification-evidence")
      .createSignedUrl(doc.storage_path, 60);
    if (error || !signedUrl) return fail("internal_error", "Failed to generate download URL");
    return ok({
      signed_url: signedUrl.signedUrl,
      expires_in_seconds: 60,
      evidence_type: doc.evidence_type,
      created_at: doc.created_at,
    });
  });
}
