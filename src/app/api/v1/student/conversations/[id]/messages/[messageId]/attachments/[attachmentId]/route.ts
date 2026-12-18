/** GET a short-lived authenticated Cloudinary URL for a conversation attachment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { generateSignedUrl } from "@/lib/cloudinary/server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; messageId: string; attachmentId: string }> }) {
  return withErrorHandling(async () => {
    const { id, messageId, attachmentId } = await params;
    const conversation = uuidSchema.safeParse(id);
    const message = uuidSchema.safeParse(messageId);
    const attachment = uuidSchema.safeParse(attachmentId);
    if (!conversation.success || !message.success || !attachment.success) return fail("invalid_uuid", "Invalid attachment reference");
    const { profileId } = await requirePermission("student.messaging.read");
    const limited = await enforceRateLimit(profileId + ":student:message-attachment:download", "read");
    if (limited) return limited;
    const supabase = await createTypedClient();
    const { data: messageRow, error: messageError } = await supabase.from("messages")
      .select("id").eq("id", message.data).eq("conversation_id", conversation.data).maybeSingle();
    if (messageError || !messageRow) return fail("not_found", "Attachment not available");
    const { data: file, error } = await (supabase as any).from("message_attachments")
      .select("id, storage_path, file_name, content_type")
      .eq("id", attachment.data).eq("message_id", message.data).maybeSingle();
    if (error || !file) return fail("not_found", "Attachment not available");
    const resourceType = String(file.content_type).startsWith("image/") ? "image" : "raw";
    const downloadUrl = generateSignedUrl(file.storage_path, resourceType, 600, "authenticated");
    return ok({ download_url: downloadUrl, file_name: file.file_name, content_type: file.content_type, expires_in: 600 });
  });
}
