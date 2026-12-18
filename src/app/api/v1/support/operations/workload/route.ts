/** GET /api/v1/support/operations/workload — staff workload distribution. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("support.tickets.manage_all");
    const rl = await enforceRateLimit(`${profileId}:support:ops:workload`, "read"); if (rl) return rl;

    // Use service client to aggregate — RLS would restrict to assigned-to-self.
    // The requirePermission gate ensures only supervisors reach this point.
    const svc = serviceClient();
    const { data, error } = await svc
      .from("support_tickets")
      .select(`assigned_to, status, priority`)
      .not("status", "in", '("resolved","closed")');

    if (error) return fail("internal_error", "Could not load support workload");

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
