import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const createFavouriteSchema = z.object({
  property_id: z.string().uuid(),
  unit_id: z.string().uuid().optional().nullable(),
}).strict();

/** GET /api/v1/student/favourites — list own favourites with property details.
 *  Phase 3: expanded the properties join to include slug, address, images,
 *  units (for price range + availability), and facilities — so the favourites
 *  page can render proper property cards instead of just names. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:favourites:read`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const url = new URL(request.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const perPage = Math.min(50, Math.max(1, Number(url.searchParams.get("per_page") ?? 20)));
    const from = (page - 1) * perPage;
    // Phase 3: use serviceClient for the favourites query. The select includes
    // the `slug` column which exists in the live DB but is missing from the
    // stale database.types.ts — we cast to any to bypass the type error.
    const svc = serviceClient();
    const result = await svc
      .from("favourites")
      .select(
        "id, property_id, unit_id, created_at, properties(id, name, slug, property_type, status, address, university_id, city_id, state_id, neighbourhood_id, created_at, updated_at, universities(id, name, short_name, slug), states(id, name), cities(id, name), neighbourhoods(id, name), property_images(id, cloudinary_public_id, storage_path, display_order, is_cover, format), property_facilities(facility))",
        { count: "exact" },
      )
      .eq("user_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, from + perPage - 1);
    if (result.error) {
      console.error("[student/favourites] favourites query failed", { code: result.error.code, message: result.error.message });
      return fail("internal_error", "Could not load saved properties. Please try again.");
    }
    const data = result.data as any[] | null;
    const count = result.count;

    // Fetch units for the favourited properties (to compute price_from + availability)
    const propIds = (data ?? []).map((f: { properties?: { id?: string } | null }) => f.properties?.id).filter(Boolean) as string[];
    let unitsByProp: Record<string, { rent_kobo: number; status: string }[]> = {};
    if (propIds.length > 0) {
      const { data: unitsRows, error: unitsError } = await supabase
        .from("units")
        .select("property_id, rent_kobo, status")
        .in("property_id", propIds);
      if (unitsError) {
        console.error("[student/favourites] property availability lookup failed", { code: unitsError.code, message: unitsError.message });
        return fail("internal_error", "Could not load saved property availability. Please try again.");
      }
      unitsByProp = (unitsRows ?? []).reduce(
        (acc: Record<string, { rent_kobo: number; status: string }[]>, u: { property_id: string; rent_kobo: number; status: string }) => {
          (acc[u.property_id] ??= []).push({ rent_kobo: u.rent_kobo, status: u.status });
          return acc;
        },
        {} as Record<string, { rent_kobo: number; status: string }[]>,
      );
    }

    return ok(
      (data ?? []).map((f: any) => {
        const prop = f.properties;
        if (!prop) {
          // Property was deleted or is no longer visible — return minimal info
          return {
            id: f.id,
            property_id: f.property_id,
            unit_id: f.unit_id,
            created_at: f.created_at,
            property: null,
            unavailable: true,
          };
        }
        const units = unitsByProp[prop.id] ?? [];
        const rents = units.map((u: { rent_kobo: number }) => u.rent_kobo).sort((a: number, b: number) => a - b);
        const available = units.filter((u: { status: string }) => u.status === "available").length;
        return {
          id: f.id,
          property_id: f.property_id,
          unit_id: f.unit_id,
          created_at: f.created_at,
          property: {
            ...prop,
            price_from_kobo: rents[0] ?? 0,
            price_to_kobo: rents[rents.length - 1] ?? rents[0] ?? 0,
            total_units: units.length,
            available_units: available,
          },
          unavailable: false,
        };
      }),
      { pagination: { page, perPage, total: count ?? 0 } },
    );
  });
}

/** POST /api/v1/student/favourites — add a favourite (deduped). */
export function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:favourites:mutation`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createFavouriteSchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    }
    const supabase = await createTypedClient();
    // Validate the property exists + is published (RLS: published visible to authenticated).
    const { data: prop, error: propertyError } = await supabase
      .from("properties")
      .select("id, status")
      .eq("id", parsed.data.property_id)
      .maybeSingle();
    if (propertyError) return fail("internal_error", "Could not validate the selected property");
    if (!prop) return fail("not_found", "Property not available");
    if (parsed.data.unit_id) {
      const { data: unit, error: unitError } = await supabase
        .from("units")
        .select("id")
        .eq("id", parsed.data.unit_id)
        .eq("property_id", parsed.data.property_id)
        .maybeSingle();
      if (unitError) return fail("internal_error", "Could not validate the selected unit");
      if (!unit) return fail("validation_failed", "Unit does not belong to the specified property");
    }
    // Pre-check for existing favourite (NULL unit_id is distinct in PG UNIQUE,
    // so the constraint alone doesn't dedupe property-level favourites).
    const { data: existing, error: existingError } = await supabase
      .from("favourites")
      .select("id")
      .eq("user_id", profileId)
      .eq("property_id", parsed.data.property_id)
      .maybeSingle() as { data: { id: string } | null };
    if (existingError) return fail("internal_error", "Could not check saved property status");
    // For unit-specific favourites, check unit_id match too.
    if (existing) {
      // Re-check: if unit_id was provided, ensure the existing favourite has the same unit_id
      if (parsed.data.unit_id) {
        const { data: existingUnit, error: existingUnitError } = await supabase
          .from("favourites")
          .select("id")
          .eq("user_id", profileId)
          .eq("property_id", parsed.data.property_id)
          .eq("unit_id", parsed.data.unit_id)
          .maybeSingle();
        if (existingUnitError) return fail("internal_error", "Could not check saved property status");
        if (existingUnit) return fail("duplicate", "Already favourited", { status: 409 });
      } else {
        // property-level favourite (unit_id null) — check for an existing null-unit favourite
        const { data: existingNull, error: existingNullError } = await supabase
          .from("favourites")
          .select("id")
          .eq("user_id", profileId)
          .eq("property_id", parsed.data.property_id)
          .is("unit_id", null)
          .maybeSingle();
        if (existingNullError) return fail("internal_error", "Could not check saved property status");
        if (existingNull) return fail("duplicate", "Already favourited", { status: 409 });
      }
    }
    // Insert (RLS: self only).
    const { data, error } = await supabase
      .from("favourites")
      .insert({ user_id: profileId, property_id: parsed.data.property_id, unit_id: parsed.data.unit_id ?? null })
      .select("id, property_id, unit_id, created_at")
      .single();
    if (error) {
      // 23505 = unique violation → already favourited (conflict, not error)
      if (error.code === "23505") return fail("duplicate", "Already favourited", { status: 409 });
      return fail("internal_error", "Could not create favourite");
    }
    return created(data);
  });
}
