/** POST /api/v1/landlord/agents/[id]/approve — approve a pending agent assignment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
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
    const { data: approvedId, error } = await supabase.rpc("approve_property_agent_assignment", {
      p_assignment_id: parsed.data,
    });
    if (error) {
      if (error.code === "P0001") return fail("conflict", "Assignment is not pending or is not available to this landlord");
      if (error.code === "42501") return fail("not_found", "Resource not available");
      if (error.code === "22023") return fail("conflict", "Target agent account is no longer active");
      return fail("internal_error", "Could not approve assignment");
    }
    if (!approvedId) return fail("conflict", "Assignment changed before approval");
    return ok({ approved: true, assignment_id: approvedId });
  });
}
