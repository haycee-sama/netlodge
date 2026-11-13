/** POST /api/v1/student/conversations/[id]/messages/[messageId]/report
 *  — report an inappropriate message.
 *
 *  Phase 2: message reporting endpoint. Uses the message_reports table
 *  (migration 0069). RLS ensures only conversation participants can report
 *  (the messages table RLS already filters by participation). The
 *  unique(message_id, reporter_id) constraint prevents duplicate reports.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const reportSchema = z.object({
  reason: z.string().min(10).max(1000),
}).strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> },
) {
  return withErrorHandling(async () => {
    const { id: conversationId, messageId } = await params;
    const parsedConv = uuidSchema.safeParse(conversationId);
    const parsedMsg = uuidSchema.safeParse(messageId);
    if (!parsedConv.success || !parsedMsg.success) return fail("invalid_uuid", "Invalid id");

    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:message:report`, "mutation"); if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Reason must be 10-1000 characters", { details: parsed.error.issues });

    const supabase = await createTypedClient();

    // Verify the message exists in this conversation and the student is a participant
    // (messages RLS already filters by participation — if we can see it, we're authorized)
    const { data: msg, error: msgErr } = await supabase
      .from("messages")
      .select("id, sender_id")
      .eq("id", parsedMsg.data)
      .eq("conversation_id", parsedConv.data)
      .maybeSingle();

    if (msgErr || !msg) return fail("not_found", "Message not found");
    if (msg.sender_id === profileId) return fail("conflict", "Cannot report your own message");

    // Insert the report (RLS: reporter_id = self_profile_id())
    const { data, error } = await (supabase as any)
      .from("message_reports")
      .insert({
        message_id: parsedMsg.data,
        reporter_id: profileId,
        reason: parsed.data.reason,
      })
      .select("id, status, created_at")
      .single();

    if (error) {
      if (error.code === "23505") return fail("duplicate", "You have already reported this message", { status: 409 });
      return fail("internal_error", "Could not submit report");
    }

    return ok(data);
  });
}
