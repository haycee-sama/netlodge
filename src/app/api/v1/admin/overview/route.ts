import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/overview — administrative summary. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.users.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:overview:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // User counts (RLS: admin.users.read_all allows reading all profiles)
    const [{ count: totalUsers, error: totalUsersError }, { count: activeUsers, error: activeUsersError }] = await Promise.all([
      supabase.from("profiles").select("*", { count: "exact", head: true }),
      supabase.from("profiles").select("*", { count: "exact", head: true }).eq("account_status", "active"),
    ]);
    if (totalUsersError || activeUsersError) return fail("internal_error", "Could not load admin user metrics");
    // Verification cases by status (RLS: officer or admin can read all)
    const [
      { count: pendingCases, error: pendingCasesError },
      { count: approvedCases, error: approvedCasesError },
      { count: rejectedCases, error: rejectedCasesError },
    ] = await Promise.all([
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "approved"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "rejected"),
    ]);
    if (pendingCasesError || approvedCasesError || rejectedCasesError) {
      return fail("internal_error", "Could not load verification metrics");
    }
    return ok({
      users: { total: totalUsers ?? 0, active: activeUsers ?? 0 },
      verification_cases: {
        pending: pendingCases ?? 0,
        approved: approvedCases ?? 0,
        rejected: rejectedCases ?? 0,
      },
    });
  });
}
