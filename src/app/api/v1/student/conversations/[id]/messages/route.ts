/** GET /api/v1/student/conversations/[id]/messages — list messages. POST — send message. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { verifyCloudinaryAsset, BUCKET_CONFIG } from "@/lib/cloudinary/server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid conversation id");
    const { profileId } = await requirePermission("student.messaging.read");
    const rl = await enforceRateLimit(`${profileId}:student:messages:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await (supabase as any)
      .from("messages").select(`
        id, sender_id, body, status, created_at,
        message_attachments (id, storage_path, file_name, content_type, file_size )
      `)
      .eq("conversation_id", parsed.data).order("created_at", { ascending: true }).limit(100);
    if (error) {
      console.error("[student/messages] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? []);
  });
}

// Phase 3 hardened: the client passes a Cloudinary public_id obtained from
// POST /api/v1/student/conversations/[id]/attachments/upload-auth. We verify:
//   1. The public_id matches the caller's own folder for THIS conversation:
//      netlodge/message-attachments/{profileId}/{conversationId}/
//      This stops a student from registering an asset from another user,
//      another conversation, or an arbitrary Cloudinary account.
//   2. The asset actually exists in Cloudinary (Admin API) and that its
//      reported bytes match what the client claimed in file_size. We trust
//      Cloudinary's record over the client's claim.
//   3. The claimed content_type matches the bucket's allowed MIME list.
const cfg = BUCKET_CONFIG["message-attachments"];
const sendSchema = z.object({
  body: z.string().min(1).max(5000),
  attachment: z.object({
    cloudinary_public_id: z.string().min(1).max(500),
    file_name: z.string().max(255),
    content_type: z.enum(cfg.allowedMimeTypes as [string, ...string[]]),
    file_size: z.number().int().min(1).max(cfg.maxSizeBytes),
  }).optional(),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid conversation id");
    const { profileId } = await requirePermission("student.messaging.send");
    const rl = await enforceRateLimit(`${profileId}:student:messages:send`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = sendSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data: messageId, error } = await supabase.rpc("send_message", {
      p_conversation_id: parsed.data, p_body: p.data.body,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not a participant in this conversation");
      if (/conversation not found/i.test(m)) return fail("not_found", "Conversation not found");
      if (/message body required/i.test(m)) return fail("validation_failed", "Message body required");
      if (/too long/i.test(m)) return fail("validation_failed", "Message too long");
      return fail("internal_error", "Could not send message");
    }

    // Phase 3 hardened: verify + register attachment if provided.
    if (p.data.attachment && messageId) {
      const callerFolder = `netlodge/message-attachments/${profileId}/${parsed.data}/`;
      const publicId = p.data.attachment.cloudinary_public_id;
      if (!publicId.startsWith(callerFolder)) {
        return fail("validation_failed", "Attachment does not belong to this conversation");
      }
      // Cloudinary resource_type: image for images, raw for everything else.
      const isImage = p.data.attachment.content_type.startsWith("image/");
      const { data: asset, error: assetErr } = await verifyCloudinaryAsset(
        publicId,
        isImage ? "image" : "raw",
      );
      if (assetErr || !asset) {
        return fail("not_found", "Uploaded attachment not found in Cloudinary");
      }
      // Trust Cloudinary's byte count over the client's claim.
      if (asset.bytes !== p.data.attachment.file_size) {
        return fail("validation_failed", "Reported file size does not match uploaded asset");
      }
      // API-1C Batch 2: use the RLS-respecting typed client. The send_message
      // RPC (above) already verified the caller is a conversation participant
      // and set sender_id = self_profile_id(); the message_attachments_insert_sender
      // RLS policy enforces sender-only insert. service-role was unnecessary.
      await supabase.from("message_attachments").insert({
        message_id: messageId,
        storage_path: publicId,
        file_name: p.data.attachment.file_name,
        content_type: p.data.attachment.content_type,
        file_size: asset.bytes,
        uploaded_by: profileId,
      });
    }

    return ok({ message_id: messageId });
  });
}
