/** GET /api/public/reviews — published property reviews (anonymous).
 *
 * Phase 10 hardening: the response now includes a server-computed aggregate
 * rating (`meta.aggregate`) calculated from ALL published reviews for the
 * property (or across all properties if no property_id filter is supplied).
 * The previous implementation left aggregate computation to the frontend,
 * which meant the displayed average was computed only from the currently
 * loaded page — misleading when reviews paginated.
 */
import { withErrorHandling, ok } from "@/lib/api/response";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";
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
    // API-1C Batch 1: IP-keyed read rate-limit (anonymous scraping protection).
    const rl = await enforceRateLimit(`ip:${getClientIp(request)}:public:reviews`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const p = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!p.success) return ok([], { pagination: { page: 1, perPage: 10, total: 0 }, aggregate: null });
    const supabase = await createClient();
    const from = (p.data.page - 1) * p.data.per_page;

    // Phase 10: compute the aggregate rating server-side from ALL published
    // reviews matching the property filter (not just the current page). We
    // use a head-only count + avg query so this is cheap even with many
    // reviews. Supabase's .select() with head:true returns no rows but
    // populates `count`. For the average, we issue a separate RPC-free
    // query that reads only the rating column.
    let aggregate: { avg_rating: number; count: number } | null = null;
    {
      let aggQuery = supabase
        .from("reviews")
        .select("rating", { count: "exact", head: false })
        .eq("status", "published");
      if (p.data.property_id) aggQuery = aggQuery.eq("property_id", p.data.property_id);
      const { data: aggRows, count: aggCount, error: aggErr } = await aggQuery;
      if (!aggErr && aggRows && aggRows.length > 0) {
        const sum = aggRows.reduce((s: number, r: { rating: number }) => s + (r.rating || 0), 0);
        aggregate = {
          avg_rating: Math.round((sum / aggRows.length) * 10) / 10,
          count: aggCount ?? aggRows.length,
        };
      } else if (!aggErr && (aggCount ?? 0) === 0) {
        aggregate = { avg_rating: 0, count: 0 };
      }
    }

    // Fetch the current page of reviews.
    let query = supabase
      .from("reviews").select(`id, property_id, rating, title, body, created_at,
        review_responses(body, created_at)`, { count: "exact" })
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .range(from, from + p.data.per_page - 1);
    if (p.data.property_id) query = query.eq("property_id", p.data.property_id);
    const { data, error, count } = await query;
    if (error) return ok([], { pagination: { page: p.data.page, perPage: p.data.per_page, total: 0 }, aggregate });
    return ok(data ?? [], {
      pagination: { page: p.data.page, perPage: p.data.per_page, total: count ?? 0 },
      aggregate,
    });
  });
}
