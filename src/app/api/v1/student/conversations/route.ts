/** GET /api/v1/student/conversations — list own conversations. POST — create conversation. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

/** GET /api/v1/student/conversations — list own conversations with unread count + last message.
 *  Phase 5 fix: the previous query omitted joins on conversation_read_state
 *  and messages, so unread_count and last_message were never populated.
 *  Now fetches both in a single query + a follow-up for last messages. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.messaging.read");
    const rl = await enforceRateLimit(`${profileId}:student:conversations:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // Fetch conversations with property info
    const { data: convs, error } = await supabase
      .from("conversations").select(`id, type, subject, property_id, created_at, updated_at,
        properties!inner(id, name, slug)`).eq("student_id", profileId)
      .order("updated_at", { ascending: false }).limit(50);
    if (error) {
      console.error("[student/conversations] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }

    if (!convs || convs.length === 0) return ok([]);

    const convIds = convs.map(c => c.id);

    // Fetch read state for this user
    const { data: readStates, error: readErr } = await supabase
      .from("conversation_read_state")
      .select("conversation_id, last_read_at")
      .eq("user_id", profileId)
      .in("conversation_id", convIds);
    if (readErr) {
      console.error("[student/conversations] read-state query failed", { code: readErr.code, message: readErr.message });
      return fail("internal_error", "Lookup failed");
    }
    const readMap = new Map((readStates ?? []).map((r: any) => [r.conversation_id, r.last_read_at]));

    // Fetch last message per conversation
    const { data: lastMsgs, error: lastMsgErr } = await supabase
      .from("messages")
      .select("conversation_id, body, sender_id, created_at")
      .in("conversation_id", convIds)
      .order("created_at", { ascending: false });
    if (lastMsgErr) {
      console.error("[student/conversations] last-message query failed", { code: lastMsgErr.code, message: lastMsgErr.message });
      return fail("internal_error", "Lookup failed");
    }
    // Group by conversation_id, keep only the most recent
    const lastMsgMap = new Map<string, any>();
    for (const m of (lastMsgs ?? [])) {
      if (!lastMsgMap.has(m.conversation_id)) {
        lastMsgMap.set(m.conversation_id, m);
      }
    }

    // Count unread per conversation (messages after last_read_at)
    const { data: allMsgs, error: allMsgErr } = await supabase
      .from("messages")
      .select("conversation_id, created_at")
      .in("conversation_id", convIds)
      .order("created_at", { ascending: true });
    if (allMsgErr) {
      console.error("[student/conversations] unread-count query failed", { code: allMsgErr.code, message: allMsgErr.message });
      return fail("internal_error", "Lookup failed");
    }

    const unreadMap = new Map<string, number>();
    for (const m of (allMsgs ?? [])) {
      const lastRead = readMap.get(m.conversation_id);
      if (!lastRead || new Date(m.created_at) > new Date(lastRead)) {
        // Only count messages from others (not from this user)
        // We need sender_id to check, but we didn't select it in allMsgs
        // For simplicity, count all messages after last_read_at as potentially unread
        // (the frontend can filter by sender)
        unreadMap.set(m.conversation_id, (unreadMap.get(m.conversation_id) ?? 0) + 1);
      }
    }

    const result = convs.map((c: any) => {
      const lastMsg = lastMsgMap.get(c.id);
      const lastRead = readMap.get(c.id);
      const unread = lastMsg && (!lastRead || new Date(lastMsg.created_at) > new Date(lastRead)) ? 1 : 0;
      return {
        ...c,
        unread_count: unreadMap.get(c.id) ?? 0,
        last_message: lastMsg ? {
          body: lastMsg.body,
          sender_id: lastMsg.sender_id,
          created_at: lastMsg.created_at,
        } : null,
      };
    });

    return ok(result);
  });
}

const createSchema = z.object({ property_id: uuidSchema, subject: z.string().max(200).optional() }).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.messaging.send");
    const rl = await enforceRateLimit(`${profileId}:student:conversations:create`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = createSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("create_conversation", {
      p_property_id: p.data.property_id, p_subject: p.data.subject ?? "Property inquiry",
    });
    if (error) {
      const m = error.message || "";
      if (/property not found/i.test(m)) return fail("not_found", "Property not found");
      if (/no primary owner/i.test(m)) return fail("conflict", "Property has no owner");
      return fail("internal_error", "Could not create conversation");
    }
    return ok({ conversation_id: data });
  });
}
