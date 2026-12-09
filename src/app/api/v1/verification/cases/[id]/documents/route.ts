import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ALLOWED_MIME = ["image/jpeg", "image/png", "application/pdf", "image/webp"];
const MAX_SIZE = 10 * 1024 * 1024;

const uploadAuthSchema = z.object({
  evidence_type: z.enum(["identity", "address", "ownership", "management_authority", "incorporation", "tax_clearance", "inspection_report", "student_id"]),
  content_type: z.string().refine((v) => ALLOWED_MIME.includes(v), "Unsupported file type"),
  file_size: z.number().int().min(1).max(MAX_SIZE),
}).strict();

/** GET /api/v1/verification/cases/[id]/documents — list own case documents. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:documents:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Verify case ownership
    const { data: caseData, error: caseError } = await supabase
      .from("verification_cases")
      .select("id")
      .eq("id", parsed.data)
      .eq("entity_user_id", profileId)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not verify verification case");
    if (!caseData) return fail("not_found", "Resource not available");
    // List documents (RLS: uploaded_by = self OR case owner)
    const { data, error: documentsError } = await supabase
      .from("verification_documents")
      .select("id, evidence_type, storage_path, uploaded_by, created_at")
      .eq("verification_case_id", parsed.data)
      .order("created_at", { ascending: false });
    if (documentsError) return fail("internal_error", "Could not list verification documents");
    return ok(data ?? []);
  });
}

/** POST /api/v1/verification/cases/[id]/documents — upload authorization + register.
 *  Two-step: returns signed upload params; client uploads to Supabase Storage;
 *  then calls this endpoint again with storage_path to register metadata.
 *  For simplicity, this endpoint handles BOTH: if body has content_type+file_size,
 *  it returns upload auth; if body has storage_path, it registers metadata. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:documents:post`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Verify case ownership
    const { data: caseData, error: caseError } = await supabase
      .from("verification_cases")
      .select("id, status")
      .eq("id", parsed.data)
      .eq("entity_user_id", profileId)
      .maybeSingle();
    if (caseError) return fail("internal_error", "Could not verify verification case");
    if (!caseData) return fail("not_found", "Resource not available");
    // Allow uploads while the case is a draft (not_submitted), rejected, or
    // resubmission_required. Once the case moves to pending / under_review / approved /
    // rejected, uploads are blocked.
    if (!["not_submitted", "rejected", "resubmission_required"].includes(caseData.status)) {
      return fail("conflict", `Cannot upload documents when case status is '${caseData.status}'`);
    }

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");

    // Branch: upload auth request vs registration
    if ("content_type" in body && "file_size" in body) {
      // Upload authorization
      const parsedBody = uploadAuthSchema.safeParse(body);
      if (!parsedBody.success) return fail("validation_failed", "Validation failed", { details: parsedBody.error.issues });
      // Generate server-controlled storage path: verification-evidence/{caseId}/{uuid}
      const fileId = crypto.randomUUID();
      const storagePath = `${parsed.data}/${fileId}`;
      // Create signed upload URL via service-role (the bucket is private)
      const svc = serviceClient();
      const { data: signedData, error: signedErr } = await svc.storage
        .from("verification-evidence")
        .createSignedUploadUrl(storagePath);
      if (signedErr || !signedData) return fail("internal_error", "Failed to create upload URL");
      return ok({
        storage_path: storagePath,
        signed_url: signedData.signedUrl,
        token: signedData.token,
        path: signedData.path,
        bucket: "verification-evidence",
        instructions: "Upload file via PUT to signed_url with the file as the body",
      });
    }

    // Registration: verify storage object exists + register metadata
    const registerSchema = z.object({
      storage_path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i),
      evidence_type: z.enum(["identity", "address", "ownership", "management_authority", "incorporation", "tax_clearance", "inspection_report", "student_id"]),
    }).strict();
    const parsedReg = registerSchema.safeParse(body);
    if (!parsedReg.success) return fail("validation_failed", "Validation failed", { details: parsedReg.error.issues });
    // Validate storage_path starts with caseId (server-generated)
    if (!parsedReg.data.storage_path.startsWith(`${parsed.data}/`)) {
      return fail("validation_failed", "Storage path does not match this verification case");
    }
    // Verify the object exists in storage
    const svc = serviceClient();
    const { data: objInfo, error: objErr } = await svc.storage
      .from("verification-evidence")
      .list(parsed.data, { limit: 100 });
    const fileName = parsedReg.data.storage_path.split("/").slice(1).join("/");
    const uploadedObject = objInfo?.find((o) => o.name === fileName);
    if (objErr) return fail("internal_error", "Could not verify uploaded object");
    if (!uploadedObject) return fail("not_found", "Uploaded object not found in storage");
    const metadata = uploadedObject.metadata as Record<string, unknown> | null;
    const storedMime = metadata?.mimetype;
    const storedSize = Number(metadata?.size ?? metadata?.contentLength);
    if (typeof storedMime !== "string" || !ALLOWED_MIME.includes(storedMime)) {
      return fail("validation_failed", "Uploaded document has an unsupported content type");
    }
    if (!Number.isFinite(storedSize) || storedSize <= 0 || storedSize > MAX_SIZE) {
      return fail("validation_failed", "Uploaded document size is invalid");
    }
    // Insert metadata (RLS: uploaded_by = self)
    const { data, error } = await supabase
      .from("verification_documents")
      .insert({
        verification_case_id: parsed.data,
        evidence_type: parsedReg.data.evidence_type,
        storage_path: parsedReg.data.storage_path,
        uploaded_by: profileId,
      })
      .select("id, evidence_type, storage_path, created_at")
      .single();
    if (error) {
      if (error.code === "23505") return fail("duplicate", "Document already registered", { status: 409 });
      return fail("internal_error", "Document registration failed");
    }
    return created(data);
  });
}
