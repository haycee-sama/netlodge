import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { koboAmount, paginationQuerySchema, propertyTypeSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

// L-1: reuse paginationQuerySchema (accepts legacy per_page, max 100) instead
// of inline per_page (max 50). L-3: reuse the shared propertyTypeSchema instead
// of duplicating the enum locally. L-8 spirit: koboAmount for rent bounds.
const discoverQuerySchema = paginationQuerySchema.extend({
  q: z.string().max(100).optional(),
  university_id: z.string().uuid().optional(),
  state_id: z.string().uuid().optional(),
  city_id: z.string().uuid().optional(),
  neighbourhood_id: z.string().uuid().optional(),
  property_type: propertyTypeSchema.optional(),
  min_rent_kobo: koboAmount.optional(),
  max_rent_kobo: koboAmount.optional(),
  sort: z.enum(["newest", "price_asc", "price_desc"]).default("newest"),
});

/** GET /api/v1/student/discover — browse published accommodation.
 *  Returns published properties with starting rent (min unit rent) and
 *  available-unit count. Private ownership/agent/verification info excluded. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    // M-X2 (Batch 4): requireAccountActive() was called twice (the first call's
    // result was discarded). Call once and destructure profileId.
    const { profileId } = await requireAccountActive(); const rl = await enforceRateLimit(`${profileId}:student:discover:get`, "read"); if (rl) return rl;
    const parsed = discoverQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });
    }
    const q = parsed.data;
    // L-1: honor the legacy per_page alias when present.
    const page = q.page;
    const perPage = q.per_page ?? q.perPage;
    const supabase = await createTypedClient();
    // Query published properties (RLS: published visible to authenticated).
    let query = supabase
      .from("properties")
      .select(
        "id, name, description, property_type, status, address, university_id, state_id, city_id, neighbourhood_id, published_at, universities(name), cities(name), states(name), units(id, rent_kobo, status)",
        { count: "exact" },
      )
      .eq("status", "published");
    if (q.q) query = query.ilike("name", `%${q.q}%`);
    if (q.university_id) query = query.eq("university_id", q.university_id);
    if (q.state_id) query = query.eq("state_id", q.state_id);
    if (q.city_id) query = query.eq("city_id", q.city_id);
    if (q.neighbourhood_id) query = query.eq("neighbourhood_id", q.neighbourhood_id);
    if (q.property_type) query = query.eq("property_type", q.property_type);

    const from = (page - 1) * perPage;
    const to = from + q.perPage - 1;
    query = query.range(from, to);
    if (q.sort === "newest") query = query.order("published_at", { ascending: false });
    else if (q.sort === "price_asc") query = query.order("published_at", { ascending: false }); // price sort applied post-fetch below
    else query = query.order("published_at", { ascending: false });

    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Discovery query failed");

    // Compute starting rent + available units per property; apply price filter + sort.
    let results = (data ?? []).map((p) => {
      const units = (p.units ?? []) as { rent_kobo: number; status: string }[];
      const availableUnits = units.filter((u) => u.status === "available");
      const rents = availableUnits.map((u) => u.rent_kobo).filter((r) => r != null);
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        property_type: p.property_type,
        address: p.address,
        university: p.universities?.name ?? null,
        city: p.cities?.name ?? null,
        state: p.states?.name ?? null,
        starting_rent_kobo: rents.length ? Math.min(...rents) : null,
        available_units: availableUnits.length,
        published_at: p.published_at,
      };
    });
    if (q.min_rent_kobo != null) results = results.filter((r) => r.starting_rent_kobo != null && r.starting_rent_kobo >= q.min_rent_kobo!);
    if (q.max_rent_kobo != null) results = results.filter((r) => r.starting_rent_kobo != null && r.starting_rent_kobo <= q.max_rent_kobo!);
    if (q.sort === "price_asc") results.sort((a, b) => (a.starting_rent_kobo ?? Infinity) - (b.starting_rent_kobo ?? Infinity));
    if (q.sort === "price_desc") results.sort((a, b) => (b.starting_rent_kobo ?? -1) - (a.starting_rent_kobo ?? -1));

    return ok(results, { pagination: { page: page, perPage: perPage, total: count ?? 0 } });
  });
}
