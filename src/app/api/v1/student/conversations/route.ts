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
 *  Now fetches both in a single query + a follow-up for last messages.
 *  Phase X fix: also fetch the counterparty profile (landlord or agent) so the
 *  student sees the human they're talking to, not just the property name.
 *  `last_message` is flattened to a string body to match the
 *  ConversationListItem type the messaging page consumes. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.messaging.read");
    const rl = await enforceRateLimit(`${profileId}:student:conversations:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // Fetch conversations with property info. We do NOT join profiles here
    // because conversations has TWO FKs to profiles (landlord_id + agent_id)
    // and PostgREST can't disambiguate the join without an explicit FK hint
    // whose auto-generated name is not guaranteed. Instead we fetch the
    // counterparty profiles in a separate query and merge in JS below.
    const { data: convs, error } = await supabase
      .from("conversations").select(`id, type, subject, property_id, landlord_id, agent_id, created_at, updated_at,
        properties!inner(id, name, slug)`).eq("student_id", profileId)
      .order("updated_at", { ascending: false }).limit(50);
    if (error) return ok([]);

    if (!convs || convs.length === 0) return ok([]);

    const convIds = convs.map(c => c.id);

    // Collect the set of counterparty profile ids (prefer agent, then landlord).
    // We fetch all of them in a single profiles query.
    const counterpartyIds = new Set<string>();
    for (const c of convs as any[]) {
      const cp = c.agent_id ?? c.landlord_id;
      if (cp) counterpartyIds.add(cp);
    }
    let profileMap = new Map<string, any>();
    if (counterpartyIds.size > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, avatar_url")
        .in("id", [...counterpartyIds]);
      for (const p of (profiles ?? [])) profileMap.set(p.id, p);
    }

    // Fetch read state for this user
    const { data: readStates } = await supabase
      .from("conversation_read_state")
      .select("conversation_id, last_read_at")
      .eq("user_id", profileId)
      .in("conversation_id", convIds);
    const readMap = new Map((readStates ?? []).map((r: any) => [r.conversation_id, r.last_read_at]));

    // Fetch last message per conversation
    const { data: lastMsgs } = await supabase
      .from("messages")
      .select("conversation_id, body, sender_id, created_at")
      .in("conversation_id", convIds)
      .order("created_at", { ascending: false });
    // Group by conversation_id, keep only the most recent
    const lastMsgMap = new Map<string, any>();
    for (const m of (lastMsgs ?? [])) {
      if (!lastMsgMap.has(m.conversation_id)) {
        lastMsgMap.set(m.conversation_id, m);
      }
    }

    // Count unread per conversation (messages after last_read_at, not from this user)
    const { data: allMsgs } = await supabase
      .from("messages")
      .select("conversation_id, created_at, sender_id")
      .in("conversation_id", convIds)
      .order("created_at", { ascending: true });

    const unreadMap = new Map<string, number>();
    for (const m of (allMsgs ?? [])) {
      const lastRead = readMap.get(m.conversation_id);
      // Only count messages from others (not from this student) sent after
      // the last read timestamp.
      if (m.sender_id !== profileId && (!lastRead || new Date(m.created_at) > new Date(lastRead))) {
        unreadMap.set(m.conversation_id, (unreadMap.get(m.conversation_id) ?? 0) + 1);
      }
    }

    const result = convs.map((c: any) => {
      const lastMsg = lastMsgMap.get(c.id);
      // Flatten last_message to a plain string body — the messaging page's
      // ConversationListItem type expects `string | null`, and rendering an
      // object would show "[object Object]".
      const lastMessageBody = lastMsg ? (lastMsg.body as string) : null;
      // Prefer the agent (if assigned) as the counterparty, then the landlord.
      const counterpartyId = c.agent_id ?? c.landlord_id ?? null;
      const profile = counterpartyId ? profileMap.get(counterpartyId) : null;
      return {
        ...c,
        unread_count: unreadMap.get(c.id) ?? 0,
        last_message: lastMessageBody,
        last_message_at: lastMsg?.created_at ?? null,
        counterparty: profile
          ? {
              id: profile.id,
              first_name: profile.first_name,
              last_name: profile.last_name,
              avatar_url: profile.avatar_url,
              role: c.agent_id ? "agent" : "landlord",
            }
          : null,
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
