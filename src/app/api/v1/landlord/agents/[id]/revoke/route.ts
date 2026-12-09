/** POST /api/v1/landlord/agents/[id]/revoke — revoke an agent assignment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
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

    const supabase = await createTypedClient();
    const { data: revokedId, error } = await supabase.rpc("revoke_property_agent_assignment", {
      p_assignment_id: parsed.data,
      ...(p.data.reason !== undefined ? { p_reason: p.data.reason } : {}),
    });
    if (error) {
      if (error.code === "P0001") return fail("conflict", "Assignment is already revoked or is not available to this landlord");
      if (error.code === "42501") return fail("not_found", "Resource not available");
      return fail("internal_error", "Could not revoke assignment");
    }
    if (!revokedId) return fail("conflict", "Assignment changed before revocation");
    return ok({ revoked: true, assignment_id: revokedId });
  });
}
