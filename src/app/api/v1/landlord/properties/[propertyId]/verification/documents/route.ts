import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";
const MAX_SIZE = 4 * 1024 * 1024;
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
const PROPERTY_EVIDENCE = ["ownership", "management_authority", "address"] as const;

/** GET /api/v1/landlord/properties/:propertyId/verification/documents */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:property-evidence:get`, "read");
    if (rl) return rl;
    const svc = serviceClient();
    const { data: verificationCase } = await svc.from("verification_cases")
      .select("id").eq("entity_type", "property").eq("entity_property_id", propertyId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!verificationCase) return ok([]);
    const { data, error } = await svc.from("verification_documents")
      .select("id, evidence_type, review_status, review_reason, reviewed_at, created_at")
      .eq("verification_case_id", verificationCase.id).order("created_at", { ascending: false });
    if (error) return fail("internal_error", "Could not load property evidence.");
    return ok(data ?? []);
  });
}

/** POST multipart: file + evidence_type. Private object and metadata are registered atomically from the caller's perspective. */
export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:property-evidence:post`, "mutation");
    if (rl) return rl;
    if (!request.headers.get("content-type")?.toLowerCase().includes("multipart/form-data")) {
      return fail("validation_failed", "Upload a document using the document upload form.");
    }
    const form = await request.formData();
    const file = form.get("file");
    const evidence = z.enum(PROPERTY_EVIDENCE).safeParse(form.get("evidence_type"));
    if (typeof File === "undefined" || !(file instanceof File)) return fail("validation_failed", "Choose a document to upload.");
    if (!evidence.success) return fail("validation_failed", "Choose proof of ownership, authority to let, or property address.");
    if (!(ALLOWED_MIME as readonly string[]).includes(file.type)) return fail("validation_failed", "Upload a JPG, PNG, WebP, or PDF.");
    if (file.size < 1 || file.size > MAX_SIZE) return fail("validation_failed", "The document must be 4 MB or smaller.");

    const svc = serviceClient();
    const { data: verificationCase, error: caseError } = await svc.from("verification_cases")
      .select("id, status").eq("entity_type", "property").eq("entity_property_id", propertyId)
      .in("status", ["not_submitted", "under_review", "resubmission_required"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (caseError) return fail("internal_error", "Could not load the property verification case.");
    if (!verificationCase) return fail("conflict", "Prepare the property's verification case before uploading documents.");
    if (verificationCase.status === "under_review") {
      const { data: rejected } = await svc.from("verification_documents").select("id")
        .eq("verification_case_id", verificationCase.id).eq("evidence_type", evidence.data).eq("review_status", "rejected")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
      if (!rejected) return fail("conflict", "Only a document rejected by the reviewer can be replaced during review.");
    }

    const storagePath = `${verificationCase.id}/${crypto.randomUUID()}`;
    const { error: uploadError } = await svc.storage.from("verification-evidence")
      .upload(storagePath, file, { contentType: file.type, upsert: false });
    if (uploadError) return fail("internal_error", "The document could not be uploaded. Please try again.");

    const supabase = await createTypedClient();
    const { data, error } = await supabase.from("verification_documents").insert({
      verification_case_id: verificationCase.id,
      evidence_type: evidence.data,
      storage_path: storagePath,
      uploaded_by: profileId,
    }).select("id, evidence_type, review_status, review_reason, created_at").single();
    if (error) {
      await svc.storage.from("verification-evidence").remove([storagePath]);
      if (error.code === "42501") return fail("missing_permission", "Complete landlord identity verification before uploading property evidence.");
      return fail("internal_error", "The document was uploaded but could not be registered. No evidence record was saved.");
    }
    return created(data);
  });
}
