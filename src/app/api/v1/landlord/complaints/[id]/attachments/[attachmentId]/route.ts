import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { serviceClient } from "@/lib/api/service-client";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { generateSignedUrl } from "@/lib/cloudinary/server";
import { uuidSchema } from "@/lib/api/validation";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const adminDb = () => serviceClient() as unknown as SupabaseClient;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; attachmentId: string }> },
) {
  return withErrorHandling(async () => {
    const { id, attachmentId } = await params;
    const complaintId = uuidSchema.safeParse(id);
    const fileId = uuidSchema.safeParse(attachmentId);
    if (!complaintId.success || !fileId.success) return fail("invalid_uuid", "Invalid attachment reference");
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(`${profileId}:landlord:complaints:evidence:download`, "read");
    if (rl) return rl;

    // The user-scoped query is the authorization boundary: RLS limits the
    // visible complaint to current ownership/delegated property scope.
    const userDb = await createTypedClient();
    const { data: complaint, error: complaintError } = await userDb
      .from("tenant_complaints").select("id").eq("id", complaintId.data).maybeSingle();
    if (complaintError) return fail("internal_error", "Could not verify complaint access");
    if (!complaint) return fail("not_found", "Attachment not available");

    const { data, error } = await adminDb().from("tenant_complaint_attachments")
      .select("id,complaint_id,storage_path,file_name,content_type,resource_type")
      .eq("id", fileId.data).eq("complaint_id", complaintId.data).maybeSingle();
    if (error) return fail("internal_error", "Could not load evidence metadata");
    if (!data) return fail("not_found", "Attachment not available");

    const url = generateSignedUrl(data.storage_path, data.resource_type === "raw" ? "raw" : "image", 300, "authenticated");
    return ok({ url, file_name: data.file_name, content_type: data.content_type, expires_in: 300 }, undefined, {
      headers: { "Cache-Control": "no-store" },
    });
  });
}
