/** GET /api/v1/agent/conversations — list conversations for assigned properties. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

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
