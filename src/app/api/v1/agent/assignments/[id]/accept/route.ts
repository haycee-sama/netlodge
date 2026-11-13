/**
 * POST /api/v1/agent/assignments/[id]/accept — agent accepts a pending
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
    const rl = await enforceRateLimit(`${profileId}:agent:assignment:accept`, "mutation"); if (rl) return rl;

    const supabase = await createTypedClient();
    // Fetch the assignment and verify it belongs to this agent + is pending
    const { data: assignment } = await supabase
      .from("property_agent_assignments")
      .select("id, agent_user_id, status")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!assignment) return fail("not_found", "Resource not available");
    if (assignment.agent_user_id !== profileId) return fail("not_found", "Resource not available");
    if (assignment.status !== "pending") return fail("conflict", `Assignment is already ${assignment.status}`);

    // Accept by setting status to 'approved' (the landlord already created the
    // assignment; the agent accepting confirms they're willing to take it on)
    const { error } = await supabase
      .from("property_agent_assignments")
      .update({ status: "approved", approved_at: new Date().toISOString() })
      .eq("id", parsed.data)
      .eq("status", "pending");
    if (error) return fail("internal_error", "Could not accept assignment");

    await supabase.rpc("log_audit_event", { p_action: "assignment.accepted", p_resource_type: "property_agent_assignment", p_resource_id: parsed.data, p_severity: "info" });
    return ok({ accepted: true });
  });
}
