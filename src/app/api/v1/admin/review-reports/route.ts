/** GET /api/v1/admin/review-reports — list pending/all review reports. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.reviews.moderate");
    const rl = await enforceRateLimit(`${profileId}:admin:review-reports:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "pending"; // pending|reviewed|dismissed|actioned|all

    const supabase = await createTypedClient();
    let query = supabase
      .from("review_reports")
      .select(`id, review_id, reporter_id, reason, status, reviewed_by, reviewed_at, resolution_note, created_at,
        reviews!inner(id, rating, title, body, status, property_id, student_id,
          properties(id, name, slug))`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50);
    if (status !== "all" && ["pending", "reviewed", "dismissed", "actioned"].includes(status)) {
      query = query.eq("status", status as "pending" | "reviewed" | "dismissed" | "actioned");
    }
    const { data, count, error } = await query;
    // A DB error must NOT be reported as an empty list with HTTP 200 (false
    // "no reports"). Surface internal_error; the underlying error is logged
    // server-side. An empty result still returns a legitimate 200 below.
    if (error) {
      console.error("[admin/review-reports] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page: 1, perPage: 50, total: count ?? 0 } });
  });
}
