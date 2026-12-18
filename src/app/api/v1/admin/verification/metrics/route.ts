import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

const STATUSES = ["pending", "under_review", "approved", "rejected", "resubmission_required"] as const;

/** GET /api/v1/admin/verification/metrics — RLS-scoped aggregate counts. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf(
      "verification.students.read",
      "verification.landlords.read",
      "verification.agents.read",
      "verification.properties.read",
    );
    const limited = await enforceRateLimit(`${profileId}:admin:verification:metrics`, "read");
    if (limited) return limited;

    const supabase = await createTypedClient();
    const results = await Promise.all(STATUSES.map((status) =>
      supabase
        .from("verification_cases")
        .select("id", { count: "exact", head: true })
        .eq("status", status)
    ));

    if (results.some((result) => result.error)) {
      return fail("internal_error", "Could not load verification metrics");
    }

    const counts = Object.fromEntries(
      STATUSES.map((status, index) => [status, results[index].count ?? 0])
    ) as Record<(typeof STATUSES)[number], number>;

    return ok({ verification_cases: counts });
  });
}
