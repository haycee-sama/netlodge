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
    // Atomically accept only if this caller is the invited agent and the
    // assignment remains pending; the database RPC enforces both conditions.
    const { data: accepted, error } = await supabase.rpc(
      "accept_property_agent_assignment",
      { p_assignment_id: parsed.data },
    );
    if (error) return fail("internal_error", "Could not accept assignment");
    if (!accepted) return fail("conflict", "Assignment is no longer pending or is not available to this agent");

    const { error: auditError } = await supabase.rpc("log_audit_event", {
      p_action: "assignment.accepted",
      p_resource_type: "property_agent_assignment",
      p_resource_id: parsed.data,
      p_severity: "info",
    });
    if (auditError) console.error("Assignment accepted but audit logging failed", { assignmentId: parsed.data, error: auditError.message });
    return ok({ accepted: true });
  });
}
