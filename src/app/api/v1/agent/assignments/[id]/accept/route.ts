/**
 * POST /api/v1/agent/assignments/[id]/accept — agent accepts a pending
 * assignment invitation.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");
    const { profileId } = await requireRole("agent");
    const rl = await enforceRateLimit(`${profileId}:agent:assignment:accept`, "mutation"); if (rl) return rl;

    const supabase = await createTypedClient();
    // Atomically accept only if this caller is the invited agent and the
    // assignment remains pending; the database RPC enforces both conditions.
    const { data: acceptedId, error } = await supabase.rpc(
      "accept_assignment",
      { p_assignment_id: parsed.data },
    );
    if (error) {
      if (error.code === "P0001") {
        return fail("conflict", "Assignment is no longer pending or is not available to this agent");
      }
      return fail("internal_error", "Could not accept assignment");
    }
    if (!acceptedId) return fail("conflict", "Assignment is no longer pending");
    return ok({ accepted: true, assignment_id: acceptedId });
  });
}
