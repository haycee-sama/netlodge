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

    // API-1C Batch 2: use the RLS-respecting typed client. The
    // `assignments_select_landlord_or_agent` SELECT policy scopes rows to the
    // caller's own assignments, and the `assignments_update_landlord` UPDATE
    // policy (WITH CHECK landlord_user_id = self_profile_id() AND owns_property)
    // is strictly tighter than the JS ownership check below — service-role was
    // unnecessary here.
    const supabase = await createTypedClient();

    // Get the assignment and verify ownership (defense-in-depth; RLS already scopes this).
    const { data: assignment } = await supabase
      .from("property_agent_assignments")
      .select("property_id, landlord_user_id, status")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!assignment) return fail("not_found", "Assignment not found");
    if (assignment.landlord_user_id !== profileId) return fail("unauthorized", "Not your assignment");
    if (assignment.status !== "pending") return fail("conflict", "Assignment is not pending");

    const { error } = await supabase
      .from("property_agent_assignments")
      .update({ status: "approved", approved_at: new Date().toISOString(), approved_by: profileId })
      .eq("id", parsed.data);
    if (error) return fail("internal_error", "Could not approve assignment");
    return ok({ approved: true });
  });
}
