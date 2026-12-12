import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail, created } from "@/lib/api/response";
import { serviceClient } from "@/lib/api/service-client";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uploadToCloudinary, deleteFromCloudinary, validateFile, generateSignedUrl } from "@/lib/cloudinary/server";
import { uuidSchema } from "@/lib/api/validation";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const adminDb = () => serviceClient() as unknown as SupabaseClient;
const MAX_ATTACHMENTS = 5;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid complaint id");
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:complaints:attachments:list`, "read");
    if (rl) return rl;

    const userDb = await createTypedClient();
    const { data: complaint, error: complaintError } = await userDb
      .from("tenant_complaints").select("id")
      .eq("id", parsed.data).eq("requester_profile_id", profileId).maybeSingle();
    if (complaintError) return fail("internal_error", "Could not verify complaint access");
    if (!complaint) return fail("not_found", "Complaint not available");

    const { data, error } = await adminDb().from("tenant_complaint_attachments")
      .select("id,file_name,content_type,size_bytes,created_at,storage_path,resource_type")
      .eq("complaint_id", parsed.data).order("created_at", { ascending: true });
    if (error) return fail("internal_error", "Could not load complaint attachments");
    const items = (data ?? []).map(item => ({
      id: item.id,
      file_name: item.file_name,
      content_type: item.content_type,
      size_bytes: item.size_bytes,
      created_at: item.created_at,
      preview_url: item.content_type.startsWith("image/")
        ? generateSignedUrl(item.storage_path, "image", 300, "authenticated")
        : null,
    }));
    return ok(items, undefined, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid complaint id");
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:complaints:attachments:upload`, "mutation");
    if (rl) return rl;

    const userDb = await createTypedClient();
    const { data: complaint, error: complaintError } = await userDb
      .from("tenant_complaints").select("id")
      .eq("id", parsed.data).eq("requester_profile_id", profileId).maybeSingle();
    if (complaintError) return fail("internal_error", "Could not verify complaint access");
    if (!complaint) return fail("not_found", "Complaint not available");

    const form = await request.formData();
    const candidate = form.get("file");
    if (!(candidate instanceof File)) return fail("validation_failed", "Choose a file to upload");
    if (candidate.size < 1 || candidate.size > 10 * 1024 * 1024) {
      return fail("validation_failed", "Each file must be 10 MB or smaller");
    }
    const validation = validateFile("ticket-attachments", { size: candidate.size, type: candidate.type });
    if (validation) return fail("validation_failed", validation);

    const admin = adminDb();
    const { count, error: countError } = await admin.from("tenant_complaint_attachments")
      .select("id", { count: "exact", head: true }).eq("complaint_id", parsed.data);
    if (countError) return fail("internal_error", "Could not check attachment limit");
    if ((count ?? 0) >= MAX_ATTACHMENTS) return fail("unprocessable", "A complaint can have up to five evidence files");

    const fileName = candidate.name.replace(/[\\/\\0]/g, "_").trim().slice(0, 255) || "evidence";
    const uploaded = await uploadToCloudinary("ticket-attachments", {
      name: fileName,
      size: candidate.size,
      type: candidate.type,
      buffer: await candidate.arrayBuffer(),
    }, parsed.data, profileId);
    if (uploaded.error || !uploaded.data) return fail("internal_error", "Evidence upload failed");

    const { data, error } = await admin.from("tenant_complaint_attachments").insert({
      complaint_id: parsed.data,
      uploaded_by: profileId,
      storage_path: uploaded.data.publicId,
      file_name: fileName,
      content_type: candidate.type,
      size_bytes: uploaded.data.bytes,
      resource_type: uploaded.data.resourceType === "raw" ? "raw" : "image",
    }).select("id,file_name,content_type,size_bytes,created_at").single();

    if (error || !data) {
      await deleteFromCloudinary(uploaded.data.publicId, uploaded.data.resourceType === "raw" ? "raw" : "image", { deliveryType: "authenticated" });
      return fail("internal_error", "Could not save evidence metadata");
    }
    return created(data);
  });
}
