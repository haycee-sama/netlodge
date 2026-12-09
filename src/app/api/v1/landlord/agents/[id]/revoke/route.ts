/** POST /api/v1/landlord/agents/[id]/revoke — revoke an agent assignment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const revokeSchema = z.object({ reason: z.string().min(1).max(500).optional() }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");
    const { profileId } = await requirePermission("landlord.agents.revoke");
    const rl = await enforceRateLimit(`${profileId}:landlord:agents:revoke`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => ({}));
    const p = revokeSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed");

    const svc = serviceClient();
    const { data: assignment, error: assignmentError } = await svc
      .from("property_agent_assignments")
      .select("landlord_user_id, agent_user_id, property_id, status")
      .eq("id", parsed.data)
      .maybeSingle();
    if (assignmentError) return fail("internal_error", "Could not load assignment");
    if (!assignment) return fail("not_found", "Assignment not found");
    if (assignment.landlord_user_id !== profileId) return fail("unauthorized", "Not your assignment");
    if (assignment.status === "revoked") return fail("conflict", "Already revoked");

    const { data: revoked, error: revokeError } = await svc
      .from("property_agent_assignments")
      .update({ status: "revoked", revoked_at: new Date().toISOString(), revoked_by: profileId })
      .eq("id", parsed.data)
      .eq("landlord_user_id", profileId)
      .eq("status", assignment.status)
      .select("id")
      .maybeSingle();
    if (revokeError) return fail("internal_error", "Could not revoke assignment");
    if (!revoked) return fail("conflict", "Assignment changed before revocation");
    const { error: auditError } = await svc.rpc("log_audit_event", {
      p_action: "agent.assignment_revoked",
      p_resource_type: "property_agent_assignment",
      p_resource_id: parsed.data,
      p_severity: "warning",
      p_actor_user_id: profileId,
      p_new_value: { property_id: assignment.property_id, agent_user_id: assignment.agent_user_id, previous_status: assignment.status, reason: p.data.reason ?? null },
    });
    if (auditError) return fail("internal_error", "Assignment revoked but audit logging failed");
    return ok({ revoked: true });
  });
}
