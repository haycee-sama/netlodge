import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET /api/v1/agent/assignments/[id] — own assignment detail. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:agent:assignment:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // RLS: agent can only read assignments where agent_user_id = self
    const { data } = await supabase
      .from("property_agent_assignments")
      .select("id, property_id, scope, status, starts_at, expires_at, approved_at, revoked_at, rejection_reason, created_at, properties(id, name, property_type, status)")
      .eq("id", parsed.data)
      .eq("agent_user_id", profileId)
      .maybeSingle();
    if (!data) return fail("not_found", "Resource not available");
    return ok({
      assignment_id: data.id,
      property_id: data.property_id,
      property: data.properties,
      scope: data.scope,
      status: data.status,
      starts_at: data.starts_at,
      expires_at: data.expires_at,
      approved_at: data.approved_at,
      revoked_at: data.revoked_at,
      rejection_reason: data.rejection_reason,
      created_at: data.created_at,
    });
  });
}
