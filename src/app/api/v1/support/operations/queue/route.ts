/** GET /api/v1/support/operations/queue — supervisor queue overview (overdue, escalated, unassigned). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("support.tickets.manage_all");
    const rl = await enforceRateLimit(`${profileId}:support:ops:queue`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // Overdue: sla_due_at < now AND status not in (resolved, closed)
    const { data: overdue, count: overdueCount, error: overdueError } = await supabase
      .from("support_tickets")
      .select(`id, reference, subject, priority, status, assigned_to, sla_due_at, created_at`, { count: "exact" })
      .lt("sla_due_at", new Date().toISOString())
      .not("status", "in", '("resolved","closed")')
      .order("sla_due_at", { ascending: true })
      .limit(50);

    // Escalated
    const { data: escalated, count: escalatedCount, error: escalatedError } = await supabase
      .from("support_tickets")
      .select(`id, reference, subject, priority, status, assigned_to, escalated_by, created_at, updated_at`, { count: "exact" })
      .eq("status", "escalated")
      .order("updated_at", { ascending: false })
      .limit(50);

    // Unassigned (open + no assignee)
    const { data: unassigned, count: unassignedCount, error: unassignedError } = await supabase
      .from("support_tickets")
      .select(`id, reference, subject, priority, status, category, created_at`, { count: "exact" })
      .is("assigned_to", null)
      .in("status", ["open", "reopened"])
      .order("created_at", { ascending: false })
      .limit(50);

    if (overdueError || escalatedError || unassignedError) {
      return fail("internal_error", "Could not load the support operations queue");
    }

    return ok({
      overdue: overdue ?? [],
      escalated: escalated ?? [],
      unassigned: unassigned ?? [],
      counts: {
        overdue: overdueCount ?? 0,
        escalated: escalatedCount ?? 0,
        unassigned: unassignedCount ?? 0,
      },
    });
  });
}
