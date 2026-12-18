import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, noContent, fail, ok } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** DELETE /api/v1/verification/cases/[id]/documents/[documentId] — delete evidence.
 *  Applicants may edit evidence only while drafting or after a reviewer returns/rejects a case. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  return withErrorHandling(async () => {
    const { id, documentId } = await params;
    const parsedCase = uuidSchema.safeParse(id);
    const parsedDoc = uuidSchema.safeParse(documentId);
    if (!parsedCase.success || !parsedDoc.success) return fail("invalid_uuid", "Invalid id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:document:delete`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Verify case ownership + status
    const { data: caseData, error: caseError } = await supabase
      .from("verification_cases")
      .select("id, status")
      .eq("id", parsedCase.data)
      .eq("entity_user_id", profileId)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not verify verification case");
    if (!caseData) return fail("not_found", "Resource not available");
    if (!["not_submitted", "rejected", "resubmission_required"].includes(caseData.status)) {
      return fail("conflict", "Documents cannot be changed after submission. Wait for a reviewer to request corrections.");
    }
    // Fetch the document (RLS: uploaded_by = self)
    const { data: doc, error: docError } = await supabase
      .from("verification_documents")
      .select("storage_path, uploaded_by")
      .eq("id", parsedDoc.data)
      .eq("verification_case_id", parsedCase.data)
      .maybeSingle();
    if (docError) return fail("internal_error", "Could not verify document access");
    if (!doc) return noContent(); // idempotent
    if (doc.uploaded_by !== profileId) return fail("not_found", "Resource not available");
    // Delete DB metadata first (RLS: verification_documents_delete_admin — needs officer perm)
    // Use service-role for the DB deletion after ownership verification
    const svc = serviceClient();
    const { data: deletedRows, error: dbErr } = await svc
      .from("verification_documents")
      .delete()
      .eq("id", parsedDoc.data)
      .eq("verification_case_id", parsedCase.data)
      .eq("uploaded_by", profileId)
      .select("id");
    if (dbErr) return fail("internal_error", "Document deletion failed");
    if (!deletedRows?.length) return noContent();
    // Delete storage object (best-effort)
    try {
      await svc.storage.from("verification-evidence").remove([doc.storage_path]);
    } catch {
      // Orphaned storage object — documented; can be reconciled
    }
    return noContent();
  });
}

/** GET /api/v1/verification/cases/[id]/documents/[documentId]/download — signed download URL. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  return withErrorHandling(async () => {
    const { id, documentId } = await params;
    const parsedCase = uuidSchema.safeParse(id);
    const parsedDoc = uuidSchema.safeParse(documentId);
    if (!parsedCase.success || !parsedDoc.success) return fail("invalid_uuid", "Invalid id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:document:download`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Verify case ownership
    const { data: caseData, error: caseError } = await supabase
      .from("verification_cases")
      .select("id")
      .eq("id", parsedCase.data)
      .eq("entity_user_id", profileId)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not verify verification case");
    if (!caseData) return fail("not_found", "Resource not available");
    // Fetch document (RLS: uploaded_by = self or case owner)
    const { data: doc, error: docError } = await supabase
      .from("verification_documents")
      .select("storage_path")
      .eq("id", parsedDoc.data)
      .eq("verification_case_id", parsedCase.data)
      .maybeSingle();
    if (docError) return fail("internal_error", "Could not verify document access");
    if (!doc) return fail("not_found", "Document not found");
    // Generate short-lived signed download URL (60 seconds)
    const svc = serviceClient();
    const { data: signedUrl, error } = await svc.storage
      .from("verification-evidence")
      .createSignedUrl(doc.storage_path, 60);
    if (error || !signedUrl) return fail("internal_error", "Failed to generate download URL");
    return ok({ signed_url: signedUrl.signedUrl, expires_in_seconds: 60 });
  });
}
