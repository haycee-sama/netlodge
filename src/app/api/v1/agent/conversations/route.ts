/**
 * GET  /api/v1/agent/conversations — list conversations for assigned properties.
 * POST /api/v1/agent/conversations — start a new conversation with a student
 *   about a property the agent is assigned to. Uses the
 *   create_agent_conversation() SECURITY DEFINER RPC (migration 0060).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

/** GET — list conversations. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.messaging.read");
    const rl = await enforceRateLimit(`${profileId}:agent:conversations:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("conversations").select(`id, type, subject, property_id, student_id, created_at, updated_at,
        properties!inner(id, name, slug)`)
      .eq("agent_id", profileId).order("updated_at", { ascending: false }).limit(50);
    return ok(data ?? []);
  });
}

const createSchema = z.object({
  property_id: z.string().uuid(),
  student_id: z.string().uuid(),
  subject: z.string().max(200).optional(),
}).strict();

/** POST — create a conversation with a student about an assigned property. */
export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.messaging.send");
    const rl = await enforceRateLimit(`${profileId}:agent:conversations:create`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });

    const supabase = await createTypedClient();
    const { data: conversationId, error } = await supabase.rpc("create_agent_conversation", {
      p_property_id: parsed.data.property_id,
      p_student_id: parsed.data.student_id,
      p_subject: parsed.data.subject ?? "Property inquiry",
    });

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/no active assignment/i.test(msg)) return fail("not_found", "Resource not available");
      if (error.code === "42501" || /not authorized|not delegated|permission required/i.test(msg)) {
        return fail("missing_permission", "You do not have access to this information.");
      }
      return fail("internal_error", "Could not create conversation");
    }

    return created({ conversation_id: conversationId });
  });
}
