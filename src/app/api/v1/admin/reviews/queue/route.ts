/** GET /api/v1/admin/reviews/queue — moderation queue (all reviews, filterable by status). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export const querySchema = z.object({
  status: z.enum(["published", "hidden", "removed", "draft", "all"]).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.reviews.moderate");
    const rl = await enforceRateLimit(`${profileId}:admin:reviews:queue`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid review queue filters");
    const { status, page, per_page: perPage } = parsed.data;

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
    if (status && status !== "all") query = query.eq("status", status);
    const { data, count, error } = await query;
    if (error) return ok([], { pagination: { page, perPage, total: 0 } });
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
