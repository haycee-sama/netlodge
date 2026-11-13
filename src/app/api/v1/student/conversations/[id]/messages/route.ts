/** GET /api/v1/student/conversations/[id]/messages — list messages. POST — send message. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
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
    if (error) return ok([]);
    return ok(data ?? []);
  });
}

const sendSchema = z.object({
  body: z.string().min(1).max(5000),
  attachment: z.object({
    storage_path: z.string().min(1).max(500),
    file_name: z.string().max(255),
    content_type: z.string().max(100),
    file_size: z.number().int().min(1).max(10 * 1024 * 1024),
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

    // Phase 3: register attachment if provided
    if (p.data.attachment && messageId) {
      const svc = (await import("@/lib/api/service-client")).serviceClient();
      await (svc as any).from("message_attachments").insert({
        message_id: messageId,
        storage_path: p.data.attachment.storage_path,
        file_name: p.data.attachment.file_name,
        content_type: p.data.attachment.content_type,
        file_size: p.data.attachment.file_size,
        uploaded_by: profileId,
      });
    }

    return ok({ message_id: messageId });
  });
}
