import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { randomUUID } from "node:crypto";
import { createRequestLogger } from "@/lib/api/logger";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/overview — administrative summary. */
export function GET() {
  // One correlationId per request, shared between the (debug) request trace,
  // any error log, and the client error response so an operator can link them.
  const correlationId = randomUUID();
  const logger = createRequestLogger({ correlationId, route: "admin/overview" });
  return withErrorHandling(
    async () => {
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
        // API-3 Batch 1: structured log via the shared logger. Expected DB
        // errors are logged at `error` with the opaque SQLSTATE code only
        // (no raw message — serializeErr strips it); the client still gets
        // the stable `internal_error` envelope. NOT a duplicate of
        // withErrorHandling's catch-all (this is a handled-in-route failure
        // that returns via `fail()`, not a thrown exception).
        logger.error("profiles count query failed", {
          err: totalUsersQ.error || activeUsersQ.error,
          profileId,
        });
        return fail("internal_error", "Overview unavailable", { correlationId });
      }
      // Verification cases by status (RLS: officer or admin can read all)
      const [pendingCasesQ, approvedCasesQ, rejectedCasesQ] = await Promise.all([
        supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "pending"),
        supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "approved"),
        supabase.from("verification_cases").select("*", { count: "exact", head: true }).eq("status", "rejected"),
      ]);
      if (pendingCasesQ.error || approvedCasesQ.error || rejectedCasesQ.error) {
        logger.error("verification_cases count query failed", {
          err: pendingCasesQ.error || approvedCasesQ.error || rejectedCasesQ.error,
          profileId,
        });
        return fail("internal_error", "Overview unavailable", { correlationId });
      }
      return ok({
        users: { total: totalUsersQ.count ?? 0, active: activeUsersQ.count ?? 0 },
        verification_cases: {
          pending: pendingCasesQ.count ?? 0,
          approved: approvedCasesQ.count ?? 0,
          rejected: rejectedCasesQ.count ?? 0,
        },
      });
    },
    { correlationId },
  );
}
