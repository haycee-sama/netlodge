import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { deleteFromCloudinary, generateSignedUrl, uploadToCloudinary, validateFile } from "@/lib/cloudinary/server";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const db = (client: Awaited<ReturnType<typeof createTypedClient>>) => client as unknown as SupabaseClient;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const requestId = uuidSchema.safeParse(id);
    if (!requestId.success) return fail("invalid_uuid", "Invalid maintenance request id");
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(profileId + ":student:maintenance:attachments:list", "read");
    if (rl) return rl;
    const supabase = db(await createTypedClient());
    const { data, error } = await supabase.from("maintenance_attachments")
      .select("id,request_id,uploaded_by_profile_id,cloudinary_public_id,original_filename,content_type,size_bytes,resource_type,created_at")
      .eq("request_id", requestId.data).order("created_at", { ascending: true });
    if (error) return fail("internal_error", "Could not load maintenance attachments");
    return ok((data ?? []).map(item => ({
      id: item.id, request_id: item.request_id, uploaded_by_profile_id: item.uploaded_by_profile_id,
      original_filename: item.original_filename, content_type: item.content_type, size_bytes: item.size_bytes,
      created_at: item.created_at,
      signed_url: generateSignedUrl(item.cloudinary_public_id, item.resource_type === "raw" ? "raw" : "image"),
    })));
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const requestId = uuidSchema.safeParse(id);
    if (!requestId.success) return fail("invalid_uuid", "Invalid maintenance request id");
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(profileId + ":student:maintenance:attachments:upload", "mutation");
    if (rl) return rl;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail("validation_failed", "A file is required");
    const validationError = validateFile("maintenance-attachments", { size: file.size, type: file.type });
    if (validationError) return fail("validation_failed", validationError);

    const supabase = db(await createTypedClient());
    // RLS checks the request participant and the exact owner/Agent capability.
    const { data: requestRow, error: requestError } = await supabase.from("maintenance_requests")
      .select("id").eq("id", requestId.data).maybeSingle();
    if (requestError) return fail("internal_error", "Could not verify maintenance request");
    if (!requestRow) return fail("not_found", "Maintenance request not found");

    const { count } = await supabase.from("maintenance_attachments").select("id", { count: "exact", head: true }).eq("request_id", requestId.data);
    if ((count ?? 0) >= 10) return fail("conflict", "Maximum 10 attachments per maintenance request");

    const uploaded = await uploadToCloudinary("maintenance-attachments", {
      name: file.name, size: file.size, type: file.type, buffer: await file.arrayBuffer(),
    }, requestId.data, profileId);
    if (uploaded.error || !uploaded.data) return fail("internal_error", "Could not upload maintenance attachment");

    const { data, error } = await supabase.from("maintenance_attachments").insert({
      request_id: requestId.data, uploaded_by_profile_id: profileId,
      cloudinary_public_id: uploaded.data.publicId,
      original_filename: file.name.slice(0,255), content_type: file.type,
      size_bytes: file.size, resource_type: uploaded.data.resourceType,
    }).select("id,request_id,original_filename,content_type,size_bytes,created_at").single();

    if (error || !data) {
      await deleteFromCloudinary(uploaded.data.publicId, uploaded.data.resourceType === "raw" ? "raw" : "image");
      if (error?.code === "42501") return fail("unauthorized", "You cannot attach files to this maintenance request");
      return fail("internal_error", "Could not register maintenance attachment");
    }
    return ok({
      ...data,
      signed_url: generateSignedUrl(uploaded.data.publicId, uploaded.data.resourceType === "raw" ? "raw" : "image"),
    });
  });
}
