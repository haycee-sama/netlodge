/** POST /api/v1/landlord/agents/[id]/approve — approve a pending agent assignment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");
    const { profileId } = await requirePermission("landlord.agents.authorize");
    const rl = await enforceRateLimit(`${profileId}:landlord:agents:approve`, "mutation"); if (rl) return rl;

    const supabase = await createTypedClient();
    const svc = serviceClient();

    // Get the assignment and verify ownership
    const { data: assignment, error: assignmentError } = await svc
      .from("property_agent_assignments")
      .select("property_id, landlord_user_id, agent_user_id, property_id, status")
      .eq("id", parsed.data)
      .maybeSingle();
    if (assignmentError) return fail("internal_error", "Could not load assignment");
    if (!assignment) return fail("not_found", "Assignment not found");
    if (assignment.landlord_user_id !== profileId) return fail("unauthorized", "Not your assignment");
    if (assignment.status !== "pending") return fail("conflict", "Assignment is not pending");

    const { data: approved, error: approvalError } = await svc
      .from("property_agent_assignments")
      .update({ status: "approved", approved_at: new Date().toISOString(), approved_by: profileId })
      .eq("id", parsed.data)
      .eq("landlord_user_id", profileId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (approvalError) return fail("internal_error", "Could not approve assignment");
    if (!approved) return fail("conflict", "Assignment changed before approval");
    const { error: auditError } = await svc.rpc("log_audit_event", {
      p_action: "agent.assignment_approved",
      p_resource_type: "property_agent_assignment",
      p_resource_id: parsed.data,
      p_severity: "info",
      p_actor_user_id: profileId,
      p_new_value: { property_id: assignment.property_id, agent_user_id: assignment.agent_user_id },
    });
    if (auditError) return fail("internal_error", "Assignment approved but audit logging failed");
    return ok({ approved: true });
  });
}
