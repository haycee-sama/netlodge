/** GET /api/v1/admin/reviews/[id] — review detail incl. responses, reports, moderation audit history. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid review id");
    const { profileId } = await requirePermission("admin.reviews.moderate");
    const rl = await enforceRateLimit(`${profileId}:admin:reviews:detail`, "read"); if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: review, error } = await supabase
      .from("reviews")
      .select(`id, property_id, booking_id, student_id, rating, title, body, status, created_at, updated_at,
        properties(id, name, slug),
        review_responses(id, responder_id, body, created_at)`)
      .eq("id", parsed.data)
      .maybeSingle();
    if (error || !review) return fail("not_found", "Review not available");

    // Reports filed against this review
    const { data: reports } = await supabase
      .from("review_reports")
      .select(`id, reporter_id, reason, status, reviewed_by, reviewed_at, resolution_note, created_at`)
      .eq("review_id", parsed.data)
      .order("created_at", { ascending: false });

    // Moderation audit history from audit_logs.
    //
    // The audit history for a review includes BOTH:
    //   1. Direct review status changes (action='review.moderated',
    //      resource_type='review', resource_id=<this review id>) — written
    //      by the moderate_review RPC.
    //   2. Report resolution events (action='review.moderated',
    //      resource_type='review_report', resource_id=<report id>) — written
    //      by the resolve_review_report RPC for each report filed against
    //      this review.
    //
    // Phase 10 fix: the previous implementation only queried (1), so report
    // resolutions were invisible in the review's moderation history. Now we
    // query both: direct review audit rows + audit rows for any report
    // filed against this review.
    //
    // Service client is used because audit_logs RLS may restrict reads for
    // non-admin scopes; the admin.reviews.moderate permission gates the route.
    //
    // Also Phase 10 fix: select `new_value` (jsonb), not `details`. The
    // `audit_logs` table (migration 0009) has columns: previous_value,
    // new_value — there is no `details` column. Migration 0053 inserts the
    // moderation payload into `new_value`. The previous Phase 9.1
    // implementation selected `details`, which caused every
    // moderation_history query to error silently and return null — the
    // frontend showed "No moderation actions yet" even when audit logs
    // existed.
    const svc = serviceClient();
    const reportIds = (reports ?? []).map((r: { id: string }) => r.id);

    // Query 1: direct review moderation audit rows.
    let directAuditQuery = svc
      .from("audit_logs")
      .select(`actor_user_id, new_value, created_at, severity, resource_type, resource_id`)
      .eq("action", "review.moderated")
      .eq("resource_type", "review")
      .eq("resource_id", parsed.data);
    // Query 2: report-resolution audit rows for reports against this review.
    // We use a separate query and merge client-side because Supabase's
    // .in() with an empty array returns 0 rows unconditionally.
    let reportAuditRows: { actor_user_id: string; new_value: Record<string, unknown> | null; created_at: string; severity: string; resource_type: string | null; resource_id: string | null }[] = [];
    if (reportIds.length > 0) {
      const { data: rRows } = await svc
        .from("audit_logs")
        .select(`actor_user_id, new_value, created_at, severity, resource_type, resource_id`)
        .eq("action", "review.moderated")
        .eq("resource_type", "review_report")
        .in("resource_id", reportIds);
      reportAuditRows = (rRows ?? []) as typeof reportAuditRows;
    }
    const { data: directAuditRows } = await directAuditQuery
      .order("created_at", { ascending: false });

    // Merge and sort by created_at descending.
    const merged = [
      ...((directAuditRows ?? []) as { actor_user_id: string; new_value: Record<string, unknown> | null; created_at: string; severity: string; resource_type: string | null; resource_id: string | null }[]),
      ...reportAuditRows,
    ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return ok({
      review,
      reports: reports ?? [],
      moderation_history: merged,
    });
  });
}
