/** GET /api/v1/support/operations/metrics — operational performance summaries. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("support.tickets.manage_all");
    const rl = await enforceRateLimit(`${profileId}:support:ops:metrics`, "read"); if (rl) return rl;

    const svc = serviceClient();

    // Status distribution
    const { data: statusData } = await svc
      .from("support_tickets")
      .select("status")
      .order("status");

    const statusCounts: Record<string, number> = {};
    for (const row of statusData ?? []) {
      statusCounts[row.status] = (statusCounts[row.status] ?? 0) + 1;
    }

    // Priority distribution
    const { data: priorityData } = await svc
      .from("support_tickets")
      .select("priority");

    const priorityCounts: Record<string, number> = {};
    for (const row of priorityData ?? []) {
      priorityCounts[row.priority] = (priorityCounts[row.priority] ?? 0) + 1;
    }

    // Category distribution
    const { data: categoryData } = await svc
      .from("support_tickets")
      .select("category");

    const categoryCounts: Record<string, number> = {};
    for (const row of categoryData ?? []) {
      categoryCounts[row.category] = (categoryCounts[row.category] ?? 0) + 1;
    }

    // Resolved tickets with first_response_at and resolved_at for avg calc
    const { data: resolvedData } = await svc
      .from("support_tickets")
      .select("created_at, first_response_at, resolved_at")
      .not("first_response_at", "is", null)
      .not("resolved_at", "is", null)
      .limit(1000);

    let avgFirstResponseMs = 0;
    let avgResolutionMs = 0;
    let count = 0;
    for (const row of resolvedData ?? []) {
      const created = new Date(row.created_at).getTime();
      const firstResp = new Date(row.first_response_at!).getTime();
      const resolved = new Date(row.resolved_at!).getTime();
      avgFirstResponseMs += (firstResp - created);
      avgResolutionMs += (resolved - created);
      count++;
    }
    if (count > 0) {
      avgFirstResponseMs = Math.round(avgFirstResponseMs / count);
      avgResolutionMs = Math.round(avgResolutionMs / count);
    }

    return ok({
      status_distribution: statusCounts,
      priority_distribution: priorityCounts,
      category_distribution: categoryCounts,
      avg_first_response_ms: avgFirstResponseMs,
      avg_resolution_ms: avgResolutionMs,
      resolved_sample_count: count,
      total_tickets: (statusData ?? []).length,
    });
  });
}
