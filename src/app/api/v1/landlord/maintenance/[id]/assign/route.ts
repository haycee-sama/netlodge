/**
 * POST /api/v1/landlord/maintenance/[id]/assign
 * Owner-authorized assignment to an Agent currently assigned to the same
 * property. The database RPC verifies ownership and Agent assignment.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  assigned_agent_profile_id: uuidSchema,
  assignment_note: z.string().trim().min(1).max(1000).optional(),
}).strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const requestId = uuidSchema.safeParse(id);
    if (!requestId.success) return fail("invalid_uuid", "Invalid maintenance request id");

    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(`${profileId}:landlord:maintenance:assign`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });

    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { data, error } = await supabase.rpc("assign_maintenance_request", {
      p_request_id: requestId.data,
      p_assigned_agent_profile_id: parsed.data.assigned_agent_profile_id,
      p_assignment_note: parsed.data.assignment_note ?? null,
    });

    if (error) {
      if (error.code === "42501") return fail("unauthorized", "Maintenance assignment is not authorized for this property");
      if (error.code === "P0002") return fail("not_found", "Maintenance request not found");
      if (error.code === "23514" || error.code === "22023") return fail("conflict", error.message);
      return fail("internal_error", "Could not assign maintenance work");
    }

    return ok({ assignment_id: data });
  });
}
