/** POST /api/v1/landlord/documents — register an uploaded landlord verification document. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const docSchema = z.object({
  verification_case_id: z.string().uuid(),
  evidence_type: z.enum(["identity", "address", "ownership", "management_authority", "incorporation", "tax_clearance", "inspection_report"]),
  storage_path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i),
  file_name: z.string().min(1).max(255).optional(),
  content_type: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]).optional(),
  size_bytes: z.number().int().positive().max(10 * 1024 * 1024).optional(),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.verification.submit");
    const rl = await enforceRateLimit(`${profileId}:landlord:doc:upload`, "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = docSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { data: caseRow, error: caseError } = await supabase
      .from("verification_cases")
      .select("id, entity_user_id, entity_type, status")
      .eq("id", p.data.verification_case_id)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not load verification case");
    if (!caseRow || caseRow.entity_user_id !== profileId || caseRow.entity_type !== "landlord") {
      return fail("not_found", "Verification case not available");
    }
    if (!["not_submitted", "rejected", "resubmission_required"].includes(caseRow.status)) {
      return fail("conflict", "Cannot add documents to a case in its current status");
    }
    if (!p.data.storage_path.startsWith(`${caseRow.id}/`)) {
      return fail("validation_failed", "Storage path does not match this verification case");
    }

    // Use the caller-scoped Storage client: the bucket policy binds uploads
    // to this exact case folder and verifies object ownership.
    const fileName = p.data.storage_path.slice(caseRow.id.length + 1);
    const { data: objects, error: storageError } = await supabase.storage
      .from("verification-evidence")
      .list(caseRow.id, { limit: 100 });
    if (storageError) return fail("internal_error", "Could not verify uploaded document");
    const uploadedObject = objects?.find((object) => object.name === fileName);
    if (!uploadedObject) return fail("not_found", "Uploaded document not found");
    const metadata = uploadedObject.metadata as Record<string, unknown> | null;
    const storedMime = metadata?.mimetype;
    const storedSize = Number(metadata?.size ?? metadata?.contentLength);
    if (typeof storedMime !== "string" || !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(storedMime)) {
      return fail("validation_failed", "Uploaded document has an unsupported content type");
    }
    if (!Number.isFinite(storedSize) || storedSize <= 0 || storedSize > 10 * 1024 * 1024) {
      return fail("validation_failed", "Uploaded document size is invalid");
    }
    if (p.data.content_type && p.data.content_type !== storedMime) {
      return fail("validation_failed", "Content type does not match uploaded document");
    }
    if (p.data.size_bytes && p.data.size_bytes !== storedSize) {
      return fail("validation_failed", "File size does not match uploaded document");
    }
    const originalName = metadata?.originalName ?? metadata?.original_name;
    if (p.data.file_name && typeof originalName === "string" && p.data.file_name !== originalName) {
      return fail("validation_failed", "File name does not match uploaded document");
    }

    const { data, error } = await supabase
      .from("verification_documents")
      .insert({
        verification_case_id: caseRow.id,
        evidence_type: p.data.evidence_type,
        storage_path: p.data.storage_path,
        uploaded_by: profileId,
      })
      .select("id")
      .single();
    if (error) return fail("internal_error", "Could not register document");
    return ok({ document_id: data.id });
  });
}
