"use client";

/**
 * NetLodge — client-side property/unit discovery service.
 * ===========================================================================
 * Phase 5.7 — migrated from legacy schema (public_properties view,
 * rentable_units, floors, additional_charges, bookings) to the rebuilt
 * schema (properties, units, property_images, unit_images).
 *
 * Uses the browser Supabase client (anon key). Public discovery is restricted
 * to properties that are both published and verification_status='approved',
 * including their units, images and facilities. RLS independently enforces it.
 *   - universities, states, cities, neighbourhoods (all rows)
 *
 * Output is shaped to the existing PropertyWithRelations / RentableUnitWithRelations
 * interfaces so legacy frontend components (PropertyCardAdapter, PropertiesPage,
 * PropertyDetailPage, SearchPageContent) continue to render without UI changes.
 *
 * Booking-related functions (getBookingPricing, createBooking,
 * fetchStudentBookings, cancelBooking) are removed — bookings are explicitly
 * out of scope for Phase 5.7 (see §16 of the Phase 5.7 spec).
 */
import { createClient } from "@/lib/supabase/client";
import { buildCloudinaryUrl } from "@/lib/cloudinary/url";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

type SupabaseClient = ReturnType<typeof createClient>;

export interface PropertyWithRelations {
  id: string;
  slug: string;
  landlord_id?: string;
  name: string;
  description: string;
  type: string;
  status: string;
  verification_status: string;
  city: string;
  state: string;
  neighbourhood_id: string | null;
  university_id: string | null;
  public_address_line: string;
  private_address_line?: string;
  latitude?: number | null;
  longitude?: number | null;
  total_floors: number;
  total_units: number;
  available_units?: number;
  occupied_units?: number;
  held_units?: number;
  price_from_kobo: number;
  price_to_kobo?: number;
  created_at: string;
  updated_at: string;
  property_images?: { id: string; public_url: string | null; storage_path: string; alt_text: string; position: number }[];
  property_facilities?: { facility: string }[];
  universities?: { id: string; name: string; short_name: string; slug: string } | null;
  neighbourhoods?: { id: string; name: string; slug: string } | null;
}

export interface RentableUnitWithRelations {
  id: string;
  identifier: string;
  slug: string | null;
  property_id: string;
  floor_id: string | null;
  unit_type: string;
  status: string;
  capacity: number;
  bedrooms: number;
  bathrooms: number;
  has_balcony: boolean;
  has_window: boolean;
  size_sqm: number | null;
  furnishing: string;
  representative_images_only: boolean;
  annual_rent_kobo: number;
  rental_period: string;
  caution_deposit_kobo: number | null;
  available_from: string | null;
  available_to: string | null;
  booking_terms: string | null;
  created_at: string;
  updated_at: string;
  unit_facilities?: { facility: string }[];
  unit_images?: { id: string; public_url: string | null; storage_path: string; alt_text: string; position: number }[];
  additional_charges?: { id: string; label: string; amount_kobo: number; frequency: string }[];
  floors?: { id: string; label: string; level: number } | null;
}

export interface FloorWithCounts {
  id: string;
  property_id: string;
  label: string;
  level: number;
  description: string | null;
  default_price_kobo: number | null;
  position: number;
  created_at: string;
  updated_at: string;
  room_count?: number;
  available_count?: number;
}

export interface ServiceResult<T> {
  data: T | null;
  error: string | null;
  /** Stable API error code for actionable client-side handling. */
  errorCode?: string;
}

/**
 * Fetch published properties with images, facilities, university and neighbourhood.
 * Supports search, university filter, neighbourhood filter, price range, unit-type
 * filter, facilities filter, sorting, and pagination.
 *
 * Phase 3 fixes:
 * - Unit-type filter: previously applied unit-type values (single_room, self_contain,
 *   etc.) against properties.property_type (hostel_block, apartment_building) → zero
 *   results. Now queries the units table for property_ids with matching unit_type,
 *   then filters properties by those IDs.
 * - Price filter: previously client-side post-fetch (only filtered the current page).
 *   Now server-side: queries units for property_ids with rent in range.
 * - Price sort: previously client-side on current page only. Now fetches all matching
 *   properties, computes price_from_kobo, sorts, then paginates client-side.
 * - Neighbourhood filter: fetchNeighbourhoods now respects universityId (joins through
 *   city_id).
 * - Public discovery returns only published properties with verification_status='approved'.
 *   Verification is read from the property verification record; publication alone
 *   never grants a public listing badge.
 * - Explicit publication and approval filters complement the database RLS policies.
 */
export async function fetchProperties(params: {
  q?: string;
  universityId?: string;
  neighbourhoodId?: string;
  minPriceKobo?: number;
  maxPriceKobo?: number;
  unitTypes?: string[];
  facilities?: string[];
  sortBy?: string;
  page?: number;
  pageSize?: number;
}): Promise<ServiceResult<{ items: PropertyWithRelations[]; total: number }>> {
  try {
    const supabase = createClient();
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 12;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    // Public search only includes properties with at least one active, bookable room.
    const { data: availableUnitRows, error: availableUnitsError } = await supabase
      .from("units").select("property_id")
      .eq("status", "available").is("deleted_at", null);
    if (availableUnitsError) return { data: null, error: sanitizeMessage(availableUnitsError.message) };
    let propIdFilter: string[] = Array.from(new Set((availableUnitRows ?? []).map((u: { property_id: string }) => u.property_id)));
    if (propIdFilter.length === 0) return { data: { items: [], total: 0 }, error: null };

    const hasUnitTypeFilter = params.unitTypes && params.unitTypes.length > 0;
    const hasPriceFilter = params.minPriceKobo !== undefined || params.maxPriceKobo !== undefined;

    if (hasUnitTypeFilter || hasPriceFilter) {
      let unitQuery = supabase.from("units").select("property_id").eq("status", "available").is("deleted_at", null);
      if (hasUnitTypeFilter && params.unitTypes) {
        unitQuery = unitQuery.in("unit_type", params.unitTypes);
      }
      if (params.minPriceKobo !== undefined) {
        unitQuery = unitQuery.gte("rent_kobo", params.minPriceKobo);
      }
      if (params.maxPriceKobo !== undefined) {
        unitQuery = unitQuery.lte("rent_kobo", params.maxPriceKobo);
      }
      const { data: unitRows, error: unitErr } = await unitQuery;
      if (unitErr) return { data: null, error: sanitizeMessage(unitErr.message) };
      const matchingPropertyIds = new Set((unitRows ?? []).map((u: { property_id: string }) => u.property_id));
      propIdFilter = propIdFilter.filter((id) => matchingPropertyIds.has(id));
      if (propIdFilter.length === 0) {
        // No properties have units matching the filter → empty result
        return { data: { items: [], total: 0 }, error: null };
      }
    }

    // --- Main properties query ---
    // For price sorting, we need ALL matching properties to sort by computed
    // price_from_kobo (which comes from units.rent_kobo). Fetch up to 100 rows,
    // sort client-side, then paginate. For other sort orders, use server-side
    // pagination directly.
    const needsClientSidePriceSort = params.sortBy === "price_asc" || params.sortBy === "price_desc";
    const effectivePageSize = needsClientSidePriceSort ? 100 : pageSize;
    const effectiveFrom = needsClientSidePriceSort ? 0 : from;
    const effectiveTo = needsClientSidePriceSort ? 99 : to;

    let query = supabase
      .from("properties")
      .select(
        `id, slug, name, description, property_type, status, verification_status, lat, lng, address,
         university_id, neighbourhood_id, city_id, state_id, created_at, updated_at,
         universities ( id, name, short_name, slug ),
         states ( id, name ),
         cities ( id, name ),
         neighbourhoods ( id, name ),
         property_images ( id, cloudinary_public_id, storage_path, display_order, is_cover, format ),
         property_facilities ( facility )`,
        { count: "exact" },
      )
      .eq("status", "published")
      .eq("verification_status", "approved");

    if (params.q) {
      query = query.or(`name.ilike.%${params.q}%,description.ilike.%${params.q}%,address.ilike.%${params.q}%`);
    }
    if (params.universityId) query = query.eq("university_id", params.universityId);
    if (params.neighbourhoodId) query = query.eq("neighbourhood_id", params.neighbourhoodId);
    if (propIdFilter) query = query.in("id", propIdFilter);

    // Server-side sort for non-price sorts
    if (params.sortBy === "newest") {
      query = query.order("created_at", { ascending: false });
    } else if (params.sortBy === "relevance" || !params.sortBy) {
      // Default: newest first (deterministic secondary sort by id)
      query = query.order("created_at", { ascending: false, nullsFirst: false });
    }

    query = query.range(effectiveFrom, effectiveTo);
    const { data, error, count } = await query;
    if (error) return { data: null, error: sanitizeMessage(error.message) };

    // Fetch units per property to derive counts + price range
    const propIds = (data ?? []).map((p: { id: string }) => p.id);
    let unitsByProp: Record<string, { rent_kobo: number; status: string }[]> = {};
    let floorCounts: Record<string, number> = {};
    if (propIds.length > 0) {
      const [{ data: unitsRows }, { data: floorRows }] = await Promise.all([
        supabase.from("units").select("property_id, rent_kobo, status").in("property_id", propIds).is("deleted_at", null),
        supabase.from("floors").select("property_id").in("property_id", propIds),
      ]);
      unitsByProp = (unitsRows ?? []).reduce(
        (acc: Record<string, { rent_kobo: number; status: string }[]>, u: { property_id: string; rent_kobo: number; status: string }) => {
          (acc[u.property_id] ??= []).push({ rent_kobo: u.rent_kobo, status: u.status });
          return acc;
        },
        {} as Record<string, { rent_kobo: number; status: string }[]>,
      );
      floorCounts = (floorRows ?? []).reduce((acc: Record<string, number>, floor: { property_id: string }) => {
        acc[floor.property_id] = (acc[floor.property_id] ?? 0) + 1;
        return acc;
      }, {} as Record<string, number>);
    }

    let items = (data ?? []).map((p: any) => adaptProperty({ ...p, total_floors: floorCounts[p.id] ?? 0 }, unitsByProp[p.id] ?? []));

    // Facilities filter (client-side — requires checking property_facilities array)
    if (params.facilities && params.facilities.length > 0) {
      items = items.filter((p) => {
        const propFacs = (p.property_facilities ?? []).map((f) => f.facility);        return params.facilities!.every((f) => propFacs.includes(f));
      });
    }

    // Price sort (client-side across all fetched rows, then paginate)
    if (needsClientSidePriceSort) {
      if (params.sortBy === "price_asc") {
        items.sort((a, b) => a.price_from_kobo - b.price_from_kobo || a.created_at.localeCompare(b.created_at));
      } else {
        items.sort((a, b) => b.price_from_kobo - a.price_from_kobo || a.created_at.localeCompare(b.created_at));
      }
      const total = items.length;
      items = items.slice(from, from + pageSize);
      return { data: { items, total }, error: null };
    }

    // For non-price sorts, the total is the count from the server
    // (facilities filter may reduce it, but we accept the slight overcount
    // since facilities filtering is client-side; the alternative would be
    // a much more complex query).
    return { data: { items, total: count ?? items.length }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch properties" };
  }
}

/**
 * Fetch a single property by slug with full details.
 */
export async function fetchPropertyBySlug(slug: string): Promise<ServiceResult<PropertyWithRelations>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("properties")
      .select(
        `id, slug, name, description, property_type, status, verification_status, lat, lng, address,
         university_id, neighbourhood_id, city_id, state_id, created_at, updated_at,
         universities ( id, name, short_name, slug ),
         states ( id, name ),
         cities ( id, name ),
         neighbourhoods ( id, name ),
         property_images ( id, cloudinary_public_id, storage_path, display_order, is_cover, format ),
         property_facilities ( facility )`,
      )
      .eq("slug", slug)
      .eq("status", "published")
      .eq("verification_status", "approved")
      .maybeSingle();
    if (error) return { data: null, error: sanitizeMessage(error.message) };
    if (!data) return { data: null, error: "Property not found" };

    const [{ data: unitsRows }, { data: floorRows }] = await Promise.all([
      supabase.from("units").select("rent_kobo, status").eq("property_id", data.id).is("deleted_at", null),
      supabase.from("floors").select("id").eq("property_id", data.id),
    ]);
    return { data: adaptProperty({ ...data, total_floors: floorRows?.length ?? 0 }, unitsRows ?? []), error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch property" };
  }
}

/**
 * Fetch floors for a property.
 * Phase 5.7: no floors table in the new schema. Returns empty list.
 */
export async function fetchFloors(propertyId: string): Promise<ServiceResult<FloorWithCounts[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("floors")
      .select("id, property_id, label, level, description, position, created_at, updated_at, units!units_floor_property_fkey(id, status, deleted_at)")
      .eq("property_id", propertyId)
      .order("position", { ascending: true })
      .order("level", { ascending: true });
    if (error) return { data: null, error: sanitizeMessage(error.message) };
    return {
      data: (data ?? []).map((floor: any) => {
        const activeRooms = (floor.units ?? []).filter((unit: any) => !unit.deleted_at);
        return {
          id: floor.id, property_id: floor.property_id, label: floor.label, level: floor.level,
          description: floor.description ?? null, default_price_kobo: null, position: floor.position,
          created_at: floor.created_at, updated_at: floor.updated_at,
          room_count: activeRooms.length,
          available_count: activeRooms.filter((unit: any) => unit.status === "available").length,
        };
      }),
      error: null,
    };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch floors" };
  }
}

/**
 * Fetch units for a property (optionally filtered by status).
 * Renamed conceptually from rentable_units to units, but preserves the old
 * export name for client-code compatibility.
 */
export async function fetchRentableUnits(params: {
  propertyId: string;
  floorId?: string;
  status?: string;
}): Promise<ServiceResult<RentableUnitWithRelations[]>> {
  try {
    const supabase = createClient();
    let query = supabase
      .from("units")
      .select(
        `id, property_id, floor_id, name, unit_type, status, capacity, rent_kobo,
         caution_fee_kobo, legal_fee_kobo, available_from, created_at, updated_at,
         floors!units_floor_property_fkey ( id, label, level ),
         unit_facilities ( facility ),
         unit_images ( id, cloudinary_public_id, storage_path, display_order, is_cover, format )`,
      )
      .eq("property_id", params.propertyId)
      .is("deleted_at", null)
      .order("name", { ascending: true });
    if (params.floorId) query = query.eq("floor_id", params.floorId);
    if (params.status) query = query.eq("status", params.status);

    const { data, error } = await query;
    if (error) return { data: null, error: sanitizeMessage(error.message) };

    return { data: (data ?? []).map((u: any) => adaptUnit(u)), error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch rooms" };
  }
}

/**
 * Fetch a single unit by ID.
 */
export async function fetchRentableUnitById(id: string): Promise<ServiceResult<RentableUnitWithRelations>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("units")
      .select(
        `id, property_id, floor_id, name, unit_type, status, capacity, rent_kobo,
         caution_fee_kobo, legal_fee_kobo, available_from, created_at, updated_at,
         floors!units_floor_property_fkey ( id, label, level ),
         unit_facilities ( facility ),
         unit_images ( id, cloudinary_public_id, storage_path, display_order, is_cover, format )`,
      )
      .eq("id", id)
      .is("deleted_at", null)
      .eq("status", "available")
      .maybeSingle();
    if (error) return { data: null, error: sanitizeMessage(error.message) };
    if (!data) return { data: null, error: "Unit not found" };
    return { data: adaptUnit(data), error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch room" };
  }
}

/**
 * Fetch universities for dropdowns/filters.
 */
export async function fetchUniversities(): Promise<ServiceResult<{ id: string; name: string; short_name: string; slug: string; city: string; state: string }[]>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("universities")
      .select(`id, name, short_name, slug, states ( id, name ), cities ( id, name )`)
      .order("name");
    if (error) return { data: null, error: sanitizeMessage(error.message) };

    const out = (data ?? []).map((u: any) => ({
      id: u.id,
      name: u.name,
      short_name: u.short_name ?? "",
      slug: u.slug ?? "",
      city: u.cities?.name ?? "",
      state: u.states?.name ?? "",
    }));
    return { data: out, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch universities" };
  }
}

/**
 * Fetch neighbourhoods, optionally filtered by the city of a given university.
 * Phase 3 fix: previously ignored the universityId parameter. Now resolves the
 * university's city_id and filters neighbourhoods by it, so selecting a
 * university actually narrows the neighbourhood dropdown.
 */
export async function fetchNeighbourhoods(universityId?: string): Promise<ServiceResult<{ id: string; name: string; slug: string; average_annual_rent_kobo: number | null }[]>> {
  try {
    const supabase = createClient();
    let query = supabase.from("neighbourhoods").select("id, name");

    // If a university is selected, narrow neighbourhoods to that university's city.
    if (universityId) {
      const { data: uni } = await supabase
        .from("universities")
        .select("city_id")
        .eq("id", universityId)
        .maybeSingle();
      if (uni?.city_id) {
        query = query.eq("city_id", uni.city_id);
      }
      // If the university has no city_id, fall through to returning all
      // neighbourhoods (better than returning none).
    }

    const { data, error } = await query.order("name");
    if (error) return { data: null, error: sanitizeMessage(error.message) };

    const out = (data ?? []).map((n: { id: string; name: string }) => ({
      id: n.id,
      name: n.name,
      slug: "",
      average_annual_rent_kobo: null,
    }));
    return { data: out, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch neighbourhoods" };
  }
}

// ---------------------------------------------------------------------------
// Booking-related functions — Phase 3+ implementation.
// Wired to the real booking API routes + get_booking_pricing RPC.
// ---------------------------------------------------------------------------

export async function getBookingPricing(params: {
  unitId: string;
  studentId?: string;
  checkIn?: string;
  checkOut?: string;
  rentalPeriod?: string;
}): Promise<ServiceResult<{
  baseRentKobo: number;
  additionalChargesKobo: number;
  cautionDepositKobo: number;
  commissionRatePct: number;
  commissionKobo: number;
  serviceFeeRatePct: number;
  serviceFeeKobo: number;
  legalFeeRatePct: number;
  legalFeeKobo: number;
  totalKobo: number;
  periodDays: number;
  rentalPeriod: string;
  isRenewal: boolean;
}>> {
  try {
    const sp = new URLSearchParams({ unit_id: params.unitId });
    if (params.checkIn) sp.set("check_in", params.checkIn);
    if (params.checkOut) sp.set("check_out", params.checkOut);
    if (params.rentalPeriod) sp.set("rental_period", params.rentalPeriod);

    const res = await fetch(`/api/v1/student/bookings/pricing?${sp.toString()}`, {
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    const json = (await res.json().catch(() => null)) as { data?: any; error?: { message?: string } } | null;
    if (!res.ok || !json?.data) {
      return { data: null, error: json?.error?.message ?? `HTTP ${res.status}` };
    }
    return { data: json.data, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch pricing" };
  }
}

export async function createBooking(params: {
  unitId: string;
  propertyId: string;
  checkIn: string;
  checkOut: string;
  rentalPeriod: string;
  idempotencyKey?: string;
}): Promise<ServiceResult<{ bookingId: string }>> {
  try {
    const res = await fetch("/api/v1/student/bookings", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",        "Idempotency-Key": params.idempotencyKey ?? `${params.unitId}-${params.checkIn}-${params.checkOut}`,
      },
      body: JSON.stringify({
        unit_id: params.unitId,
        property_id: params.propertyId,
        check_in: params.checkIn,
        check_out: params.checkOut,
        rental_period: params.rentalPeriod,
      }),
    });
    const json = (await res.json().catch(() => null)) as { data?: any; error?: { message?: string; code?: string } } | null;
    if (!res.ok || !json?.data) {
      // Map common server errors to user-friendly messages
      const code = json?.error?.code;
      const msg = json?.error?.message ?? `HTTP ${res.status}`;
      if (code === "conflict" && msg.includes("not bookable")) {
        return { data: null, error: "This unit is no longer available for booking." };
      }
      if (code === "conflict" && msg.includes("not available")) {
        return { data: null, error: "This unit is not available for the selected dates." };
      }
      if (code === "student_verification_required") {
        return { data: null, error: msg, errorCode: code };
      }
      if (code === "account_suspended") {
        return { data: null, error: "Your account is not active. Please verify your email." };
      }
      if (code === "missing_permission") {
        return { data: null, error: "Only students can book accommodation." };
      }
      return { data: null, error: msg };
    }
    // The API's canonical response field is booking_id. Refuse to report
    // success if the response is malformed; the UI must never navigate away
    // as though a booking exists when no booking identifier was returned.
    const bookingId = json.data.booking_id ?? json.data.id;
    if (typeof bookingId !== "string" || bookingId.length === 0) {
      return { data: null, error: "The booking service returned an incomplete confirmation. Refresh your bookings before trying again." };
    }
    return { data: { bookingId }, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err.message : "Failed to create booking" };
  }
}

// ---------------------------------------------------------------------------
// Adapters — new-schema row → legacy PropertyWithRelations shape
// ---------------------------------------------------------------------------

function adaptProperty(p: any, units: { rent_kobo: number; status: string }[]): PropertyWithRelations {
  const availableUnits = units.filter((u) => u.status === "available");
  const rents = availableUnits.map((u) => u.rent_kobo).sort((a, b) => a - b);
  const available = availableUnits.length;
  const occupied = units.filter((u) => u.status === "occupied").length;
  const held = units.filter((u) => u.status === "held").length;

  const images = (p.property_images ?? [])
    .map((img: any) => ({
      id: img.id,
      public_url: img.cloudinary_public_id
        ? buildCloudinaryUrl(img.cloudinary_public_id)
        : (img.storage_path && /^https?:\/\//.test(img.storage_path) ? img.storage_path : null),
      storage_path: img.storage_path ?? "",
      alt_text: "",
      position: img.display_order ?? 0,
    }))
    .sort((a: { position: number }, b: { position: number }) => a.position - b.position);

  return {
    id: p.id,
    slug: p.slug ?? "",
    landlord_id: "", // never exposed publicly
    name: p.name,
    description: p.description ?? "",
    type: p.property_type,
    status: p.status,
    verification_status: p.verification_status ?? "not_submitted",
    city: p.cities?.name ?? "",
    state: p.states?.name ?? "",
    neighbourhood_id: p.neighbourhood_id ?? null,
    university_id: p.university_id ?? null,
    public_address_line: p.address ?? "",
    private_address_line: "",
    latitude: p.lat ? Number(p.lat) : null,
    longitude: p.lng ? Number(p.lng) : null,
    total_floors: Number(p.total_floors ?? 0),
    total_units: units.length,
    available_units: available,
    occupied_units: occupied,
    held_units: held,
    price_from_kobo: rents[0] ?? 0,
    price_to_kobo: rents[rents.length - 1] ?? rents[0] ?? 0,
    created_at: p.created_at,
    updated_at: p.updated_at,
    property_images: images,
    property_facilities: (p.property_facilities ?? []).map((f: { facility: string }) => ({ facility: f.facility })),
    universities: p.universities
      ? { id: p.universities.id, name: p.universities.name, short_name: p.universities.short_name ?? "", slug: p.universities.slug ?? "" }
      : null,
    neighbourhoods: p.neighbourhoods
      ? { id: p.neighbourhoods.id, name: p.neighbourhoods.name, slug: "" }
      : null,
  };
}

function adaptUnit(u: any): RentableUnitWithRelations {
  const images = (u.unit_images ?? [])
    .map((img: any) => ({
      id: img.id,
      public_url: img.cloudinary_public_id
        ? buildCloudinaryUrl(img.cloudinary_public_id)
        : (img.storage_path && /^https?:\/\//.test(img.storage_path) ? img.storage_path : null),
      storage_path: img.storage_path ?? "",
      alt_text: "",
      position: img.display_order ?? 0,
    }))
    .sort((a: { position: number }, b: { position: number }) => a.position - b.position);

  return {
    id: u.id,
    identifier: u.name, // map unit.name → legacy identifier
    slug: null,
    property_id: u.property_id,
    floor_id: u.floor_id ?? null,
    unit_type: u.unit_type,
    status: u.status,
    capacity: u.capacity,
    bedrooms: 0, // not in new schema
    bathrooms: 0, // not in new schema
    has_balcony: false, // not in new schema
    has_window: false, // not in new schema
    size_sqm: null, // not in new schema
    furnishing: "unfurnished", // not in new schema
    representative_images_only: false,
    annual_rent_kobo: u.rent_kobo,
    rental_period: "annual", // not in new schema — assumed annual
    caution_deposit_kobo: u.caution_fee_kobo,
    available_from: u.available_from ?? null,
    available_to: null,
    booking_terms: null,
    created_at: u.created_at,
    updated_at: u.updated_at,
    unit_facilities: (u.unit_facilities ?? []).map((f: { facility: string }) => ({ facility: f.facility })),
    unit_images: images,
    additional_charges: [], // not in new schema
    floors: null, // not in new schema
  };
}