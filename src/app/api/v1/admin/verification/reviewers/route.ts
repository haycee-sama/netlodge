import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const schema = z.object({
  entity_type: z.enum(["student", "landlord", "agent", "property"]),
}).strict();

/** GET /api/v1/admin/verification/reviewers?entity_type=student */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const limited = await enforceRateLimit(`${profileId}:admin:verification:reviewers`, "read");
    if (limited) return limited;
    const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Choose a valid applicant type");
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("list_verification_reviewers", {
      p_entity_type: parsed.data.entity_type,
    });
    if (error) {
      if (error.code === "42501") return fail("missing_permission", "You are not allowed to assign verification cases");
      return fail("internal_error", "Could not load eligible reviewers");
    }
    return ok(data ?? []);
  });
}
