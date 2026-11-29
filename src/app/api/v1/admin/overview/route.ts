import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/overview — administrative summary. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.users.read_all");
    // API-1C Batch 3: expensive_read tier (10/min, fail-open). This route runs
    // 5 aggregate count queries (2x profiles + 3x verification_cases). Tighter
    // than the standard 60/min read bucket to protect against compute/DB-cost
    // abuse; fail-open so a Redis outage does not take the admin dashboard
    // offline.
    const rl = await enforceRateLimit(`${profileId}:admin:overview:get`, "expensive_read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // User counts (RLS: admin.users.read_all allows reading all profiles)
    const [{ count: totalUsers }, { count: activeUsers }] = await Promise.all([
      supabase.from("profiles").select("*", { count: "exact", head: true }),
      supabase.from("profiles").select("*", { count: "exact", head: true }).eq("account_status", "active"),
    ]);
    // Verification cases by status (RLS: officer or admin can read all)
    const [{ count: pendingCases }, { count: approvedCases }, { count: rejectedCases }] = await Promise.all([
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "approved"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "rejected"),
    ]);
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
