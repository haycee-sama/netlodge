/**
 * POST /api/v1/agent/assignments/[id]/reject — agent rejects a pending
 * assignment invitation.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const rejectSchema = z.object({ reason: z.string().trim().min(1).max(1000).optional() }).strict();

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");
    const { profileId } = await requireRole("agent");
    const rl = await enforceRateLimit(`${profileId}:agent:assignment:reject`, "mutation"); if (rl) return rl;

    const body = await _req.json().catch(() => ({}));
    const parsedBody = rejectSchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Invalid rejection reason", { details: parsedBody.error.issues });

    const supabase = await createTypedClient();
    const { data: rejectedId, error } = await supabase.rpc("reject_assignment", {
      p_assignment_id: parsed.data,
      p_reason: parsedBody.data.reason ?? "Declined by agent",
    });
    if (error) {
      if (error.code === "P0001") return fail("conflict", "Assignment is no longer pending or is not available to this agent");
      if (error.code === "42501") return fail("unauthorized", "Agent assignment permission required");
      return fail("internal_error", "Could not reject assignment");
    }
    if (!rejectedId) return fail("conflict", "Assignment is no longer pending");
    return ok({ rejected: true, assignment_id: rejectedId });
  });
}
