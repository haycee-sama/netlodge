/** GET /api/v1/support/operations/workload — staff workload distribution. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClientUntyped } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("support.tickets.manage_all");
    // API-1C Batch 3: expensive_read tier (10/min, fail-open). This route scans
    // all non-resolved support_tickets and aggregates per-assignee workload
    // client-side. Tighter than the standard 60/min read bucket to protect
    // against compute/DB-cost abuse; fail-open so a Redis outage does not take
    // the workload dashboard offline.
    const rl = await enforceRateLimit(`${profileId}:support:ops:workload`, "expensive_read"); if (rl) return rl;

    // Use service client to aggregate — RLS would restrict to assigned-to-self.
    // The requirePermission gate ensures only supervisors reach this point.
    const svc = serviceClientUntyped();
    const { data, error } = await svc
      .from("support_tickets")
      .select(`assigned_to, status, priority`)
      .not("status", "in", '("resolved","closed")');

    // M-S5: a DB error must NOT be reported as an empty workload (supervisors
    // would see a falsely idle queue). Fail with a stable code.
    if (error) {
      console.error("[support/operations/workload] aggregation query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Workload unavailable");
    }

    // Aggregate client-side
    const workload = new Map<string, { assigned_to: string; active_tickets: number; by_priority: Record<string, number> }>();
    for (const row of data ?? []) {
      if (!row.assigned_to) continue;
      const existing = workload.get(row.assigned_to) ?? { assigned_to: row.assigned_to, active_tickets: 0, by_priority: {} };
      existing.active_tickets++;
      existing.by_priority[row.priority] = (existing.by_priority[row.priority] ?? 0) + 1;
      workload.set(row.assigned_to, existing);
    }
    return ok(Array.from(workload.values()));
  });
}
