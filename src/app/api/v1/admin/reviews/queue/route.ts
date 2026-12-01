/** GET /api/v1/admin/reviews/queue — moderation queue (all reviews, filterable by status). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.reviews.moderate");
    const rl = await enforceRateLimit(`${profileId}:admin:reviews:queue`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const status = url.searchParams.get("status"); // published|hidden|removed|all
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? "20")));

    const supabase = await createTypedClient();
    // RLS for reviews allows admins with admin.reviews.moderate to see all rows.
    let query = supabase
      .from("reviews")
      .select(`id, property_id, booking_id, student_id, rating, title, body, status, created_at, updated_at,
        properties(id, name, slug),
        review_responses(id, body, created_at)`,
        { count: "exact" })
      .order("updated_at", { ascending: false })
      .range((page - 1) * perPage, page * perPage - 1);
    if (status && ["published", "hidden", "removed", "draft"].includes(status)) {
      query = query.eq("status", status as "published" | "hidden" | "removed" | "draft");
    }
    const { data, count, error } = await query;
    // A DB error must NOT be reported as an empty queue with HTTP 200 (false
    // "nothing to moderate"). Surface internal_error; the underlying error is
    // logged server-side. An empty result still returns a legitimate 200 below.
    if (error) {
      console.error("[admin/reviews/queue] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
