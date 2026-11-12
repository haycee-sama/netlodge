/** GET /api/v1/admin/reviews/queue — moderation queue (all reviews, filterable by status). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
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
    if (error) return ok([], { pagination: { page, perPage, total: 0 } });
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
