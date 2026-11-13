/**
 * POST /api/v1/agent/assignments/[id]/reject — agent rejects a pending
 * assignment invitation.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:agent:assignment:reject`, "mutation"); if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: assignment } = await supabase
      .from("property_agent_assignments")
      .select("id, agent_user_id, status")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!assignment) return fail("not_found", "Resource not available");
    if (assignment.agent_user_id !== profileId) return fail("not_found", "Resource not available");
    if (assignment.status !== "pending") return fail("conflict", `Assignment is already ${assignment.status}`);

    const { error } = await supabase
      .from("property_agent_assignments")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", parsed.data)
      .eq("status", "pending");
    if (error) return fail("internal_error", "Could not reject assignment");

    await supabase.rpc("log_audit_event", { p_action: "assignment.rejected", p_resource_type: "property_agent_assignment", p_resource_id: parsed.data, p_severity: "info" });
    return ok({ rejected: true });
  });
}
