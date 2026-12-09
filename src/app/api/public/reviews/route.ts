/** GET /api/public/reviews — published property reviews (anonymous).
 *
 * Phase 10 hardening: the response now includes a server-computed aggregate
 * rating (`meta.aggregate`) calculated from ALL published reviews for the
 * property (or across all properties if no property_id filter is supplied).
 * The previous implementation left aggregate computation to the frontend,
 * which meant the displayed average was computed only from the currently
 * loaded page — misleading when reviews paginated.
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit, getClientIp } from "@/lib/api/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  property_id: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(10),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const rateLimit = await enforceRateLimit(`public:${getClientIp(request)}:reviews:list`, "read", { failClosed: true });
    if (rateLimit) return rateLimit;
    const url = new URL(request.url);
    const p = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!p.success) {
      return fail("validation_failed", "Invalid review list filters", { details: p.error.issues });
    }
    const supabase = await createClient();
    const from = (p.data.page - 1) * p.data.per_page;

    // Aggregate in PostgreSQL so the endpoint never loads every published
    // review rating into application memory. The RPC is SECURITY INVOKER and
    // therefore respects the public published-review RLS policy.
    const { data: aggregateRows, error: aggregateError } = await supabase.rpc(
      "get_public_review_aggregate",
      { p_property_id: p.data.property_id ?? null },
    );
    if (aggregateError) return fail("internal_error", "Could not load review summary");
    const aggregateRow = Array.isArray(aggregateRows) ? aggregateRows[0] : aggregateRows;
    const aggregate = aggregateRow
      ? {
          avg_rating: Number(aggregateRow.avg_rating ?? 0),
          count: Number(aggregateRow.review_count ?? 0),
        }
      : { avg_rating: 0, count: 0 };

    // Fetch the current page of reviews.
    let query = supabase
      .from("reviews").select(`id, property_id, rating, title, body, created_at,
        review_responses(body, created_at)`, { count: "exact" })
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .range(from, from + p.data.per_page - 1);
    if (p.data.property_id) query = query.eq("property_id", p.data.property_id);
    const { data, error, count } = await query;
    if (error) return fail("internal_error", "Could not load published reviews");
    return ok(data ?? [], {
      pagination: { page: p.data.page, perPage: p.data.per_page, total: count ?? 0 },
      aggregate,
    });
  });
}
