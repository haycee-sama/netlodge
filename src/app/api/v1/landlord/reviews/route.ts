/** GET /api/v1/landlord/reviews — list reviews for properties owned by this landlord. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export const querySchema = z.object({
  status: z.enum(["published", "hidden", "removed"]).optional(),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.reviews.respond");
    const rl = await enforceRateLimit(`${profileId}:landlord:reviews:list`, "read"); if (rl) return rl;

    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid review status filter");
    const statusFilter = parsed.data.status;

    const supabase = await createTypedClient();

    // RLS on reviews allows landlord to see published + own-property reviews.
    // We filter by properties the landlord owns at the SQL level via the
    // has_property_ownership pattern — but here we rely on RLS: the typed
    // client carries the user's JWT and RLS will restrict to:
    //   status='published' OR owns_property(self, property_id) OR self is student.
    // Combined with the landlord.messaging.read permission, the visible set is
    // own-property reviews + published reviews on other properties (which is
    // fine — landlords can read public reviews too).
    let query = supabase
      .from("reviews")
      .select(`id, property_id, booking_id, student_id, rating, title, body, status, created_at, updated_at,
        properties!inner(id, name, slug),
        review_responses(id, responder_id, body, created_at)`)
      .order("created_at", { ascending: false })
      .limit(50);
    // The landlord.messaging.read permission is a proxy for "is landlord".
    // Landlord-specific filtering is enforced by RLS (owns_property).
    if (statusFilter && ["published", "hidden", "removed"].includes(statusFilter)) {
      query = query.eq("status", statusFilter as "published" | "hidden" | "removed");
    }
    const { data, error } = await query;
    if (error) return ok([]);
    // Phase 10: filter to only reviews on properties the landlord actually
    // owns. RLS allows landlords to see published reviews on other
    // landlords' properties too (they are public); for the landlord's own
    // dashboard we show only own-property reviews.
    const rows = (data ?? []) as { property_id: string }[];
    const propertyIds = Array.from(new Set(rows.map((r) => r.property_id)));
    const ownedPropertyIds = new Set<string>();
    if (propertyIds.length > 0) {
      const { data: owned } = await supabase
        .from("property_ownerships")
        .select("property_id")
        .eq("landlord_user_id", profileId)
        .in("property_id", propertyIds);
      for (const o of owned ?? []) ownedPropertyIds.add(o.property_id);
    }
    const ownPropertyReviews = rows.filter((r) => ownedPropertyIds.has(r.property_id));
    return ok(ownPropertyReviews);
  });
}
