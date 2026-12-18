import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** POST /api/v1/admin/verification/cases/[id]/start-review.
 *  Atomically claims a pending case for an authorized entity-specific reviewer.
 *  The database derives the actor, checks the permission and locks the case.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");

    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:admin:verification:start-review`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("start_verification_case_review", {
      p_case_id: parsed.data,
    });

    if (error) {
      if (error.code === "42501") return fail("missing_permission", "You are not authorized to review this case");
      if (error.code === "P0002") return fail("not_found", "Verification case not found");
      if (error.code === "55006") return fail("conflict", "This case is no longer pending review");
      return fail("internal_error", "Could not start verification review");
    }

    return ok({ updated: true, case_id: parsed.data, status: data ?? "under_review" });
  });
}
