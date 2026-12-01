import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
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
    const [totalUsersQ, activeUsersQ] = await Promise.all([
      supabase.from("profiles").select("*", { count: "exact", head: true }),
      supabase.from("profiles").select("*", { count: "exact", head: true }).eq("account_status", "active"),
    ]);
    // M-X7 (Batch 6): check errors — a DB failure must not surface as zero
    // counts (a misleading "all clear" dashboard).
    if (totalUsersQ.error || activeUsersQ.error) {
      console.error("[admin/overview] profiles count failed", { code: (totalUsersQ.error || activeUsersQ.error)?.code });
      return fail("internal_error", "Overview unavailable");
    }
    // Verification cases by status (RLS: officer or admin can read all)
    const [pendingCasesQ, approvedCasesQ, rejectedCasesQ] = await Promise.all([
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "approved"),
      supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "rejected"),
    ]);
    if (pendingCasesQ.error || approvedCasesQ.error || rejectedCasesQ.error) {
      console.error("[admin/overview] verification_cases count failed", { code: (pendingCasesQ.error || approvedCasesQ.error || rejectedCasesQ.error)?.code });
      return fail("internal_error", "Overview unavailable");
    }
    return ok({
      users: { total: totalUsersQ.count ?? 0, active: activeUsersQ.count ?? 0 },
      verification_cases: {
        pending: pendingCasesQ.count ?? 0,
        approved: approvedCasesQ.count ?? 0,
        rejected: rejectedCasesQ.count ?? 0,
      },
    });
  });
}
