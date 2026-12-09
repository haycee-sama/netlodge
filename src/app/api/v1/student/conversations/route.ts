/** GET /api/v1/student/conversations — list own conversations. POST — create conversation. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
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

    const { data: convs, error } = await supabase
      .from("conversations")
      .select("id, type, subject, property_id, student_id, landlord_id, agent_id, created_at, updated_at, properties!inner(id, name, slug)")
      .eq("student_id", profileId)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (error) return fail("internal_error", "Could not load conversations");
    if (!convs?.length) return ok([]);

    const convIds = convs.map((c) => c.id);
    const [readResult, messageResult] = await Promise.all([
      supabase
        .from("conversation_read_state")
        .select("conversation_id, last_read_at")
        .eq("user_id", profileId)
        .in("conversation_id", convIds),
      supabase
        .from("messages")
        .select("conversation_id, body, sender_id, created_at")
        .in("conversation_id", convIds)
        .order("created_at", { ascending: false }),
    ]);
    if (readResult.error || messageResult.error) {
      return fail("internal_error", "Could not load conversation activity");
    }

    const readMap = new Map(
      (readResult.data ?? []).map((row) => [row.conversation_id, row.last_read_at]),
    );
    const lastMsgMap = new Map<string, { body: string; sender_id: string; created_at: string }>();
    const unreadMap = new Map<string, number>();
    for (const message of messageResult.data ?? []) {
      if (!lastMsgMap.has(message.conversation_id)) {
        lastMsgMap.set(message.conversation_id, {
          body: message.body,
          sender_id: message.sender_id,
          created_at: message.created_at,
        });
      }
      const lastRead = readMap.get(message.conversation_id);
      if (
        message.sender_id !== profileId &&
        (!lastRead || new Date(message.created_at) > new Date(lastRead))
      ) {
        unreadMap.set(message.conversation_id, (unreadMap.get(message.conversation_id) ?? 0) + 1);
      }
    }

    // Fetch only public-facing participant fields for counterparties attached
    // to conversations already scoped to this authenticated student.
    const counterpartyIds = [...new Set(
      convs.map((conversation) => conversation.agent_id ?? conversation.landlord_id).filter(Boolean),
    )] as string[];
    const profileMap = new Map<string, { first_name: string | null; last_name: string | null; avatar_url: string | null }>();
    if (counterpartyIds.length) {
      const { data: profiles, error: profileError } = await serviceClient()
        .from("profiles")
        .select("id, first_name, last_name, avatar_url")
        .in("id", counterpartyIds);
      if (profileError) return fail("internal_error", "Could not load conversation participants");
      for (const profile of profiles ?? []) {
        profileMap.set(profile.id, {
          first_name: profile.first_name,
          last_name: profile.last_name,
          avatar_url: profile.avatar_url,
        });
      }
    }

    const result = convs.map((conversation) => {
      const lastMessage = lastMsgMap.get(conversation.id);
      const counterpartyId = conversation.agent_id ?? conversation.landlord_id;
      const profile = counterpartyId ? profileMap.get(counterpartyId) : undefined;
      return {
        ...conversation,
        unread_count: unreadMap.get(conversation.id) ?? 0,
        last_message: lastMessage?.body ?? null,
        last_message_at: lastMessage?.created_at ?? null,
        counterparty: profile && counterpartyId ? {
          id: counterpartyId,
          ...profile,
          role: conversation.agent_id ? "agent" : "landlord",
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
