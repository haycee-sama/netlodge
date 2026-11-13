/**
 * POST /api/v1/student/conversations/[id]/attachments/upload-auth
 * ===========================================================================
 * Migration 0070 — Message attachment upload (Phase 3 partial completion).
 *
 * The previous POST /api/v1/student/conversations/[id]/messages only accepted
 * a pre-uploaded `attachment` object from the client (storage_path + file_name
 * + content_type + file_size), with no server-side validation that the asset
 * existed, belonged to the caller, or matched the claimed metadata. This
 * endpoint closes that gap using the same pattern as the landlord
 * property-images flow:
 *
 *   1. Client calls this endpoint with the intended content_type + file_size.
 *   2. Server authenticates the student AND verifies they are a participant
 *      in conversation [id] (student_id match — RLS is the authoritative
 *      check; this is the early-fail).
 *   3. Server validates the file shape against the message-attachments
 *      bucket config (max 10 MB; allowed MIME list).
 *   4. Server generates a Cloudinary signed-upload payload with a
 *      SERVER-CONTROLLED public_id of the form:
 *          netlodge/message-attachments/{profileId}/{conversationId}/{uuid}
 *      The client cannot override the folder or public_id.
 *   5. Client uploads directly to Cloudinary.
 *   6. Client calls POST /api/v1/student/conversations/[id]/messages with
 *      { body, attachment: { cloudinary_public_id, file_name, content_type,
 *      file_size } }. The messages route verifies the public_id matches the
 *      caller's folder pattern AND that the asset exists via the Cloudinary
 *      Admin API before inserting into message_attachments.
 *
 * The folder embeds both the profileId and conversationId so that:
 *   - A student cannot register an attachment from another user's folder.
 *   - A student cannot register an attachment for a conversation they don't
 *     belong to (the folder simply won't match).
 *   - Future signed-URL endpoints can verify participation before issuing
 *     download URLs.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { generateSignedUploadParams, BUCKET_CONFIG } from "@/lib/cloudinary/server";
import { randomUUID } from "node:crypto";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const cfg = BUCKET_CONFIG["message-attachments"];
const ALLOWED_FORMATS = ["jpg", "png", "webp", "pdf", "txt", "docx", "xlsx"];

const uploadAuthSchema = z.object({
  content_type: z.enum(cfg.allowedMimeTypes as [string, ...string[]]),
  file_size: z.number().int().min(1).max(cfg.maxSizeBytes),
}).strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid conversation id");
    const { profileId } = await requirePermission("student.messaging.send");
    const rl = await enforceRateLimit(`${profileId}:student:messages:attachment-upload-auth`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = uploadAuthSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    // Verify the caller is a participant in this conversation.
    // RLS is the authoritative check on the messages table; this query is the
    // early-fail so we don't hand out signed upload params to a non-participant.
    const supabase = await createTypedClient();
    const { data: conv, error: convErr } = await supabase
      .from("conversations")
      .select("id")
      .eq("id", parsed.data)
      .eq("student_id", profileId)
      .maybeSingle();
    if (convErr || !conv) {
      return fail("not_found", "Conversation not available");
    }

    // Generate server-controlled Cloudinary path.
    // Embedding both profileId and conversationId in the folder lets the
    // messages POST route confirm the asset was uploaded by THIS caller for
    // THIS conversation — and lets a future download endpoint re-verify
    // participation before issuing signed URLs.
    const fileId = randomUUID();
    const folder = `netlodge/message-attachments/${profileId}/${parsed.data}`;
    const publicId = `${folder}/${fileId}`;
    const signedParams = generateSignedUploadParams(folder, publicId, {
      allowedFormats: ALLOWED_FORMATS,
      maxBytes: cfg.maxSizeBytes,
      resourceType: cfg.resourceType === "raw" ? "raw" : "auto",
    });
    return ok({
      ...signedParams,
      instructions: "POST file as multipart/form-data to upload_url with api_key, timestamp, public_id, folder, signature, allowed_formats, and file fields. Then send the resulting public_id as attachment.cloudinary_public_id in POST /api/v1/student/conversations/[id]/messages.",
    });
  });
}
