/**
 * NetLodge — Public property/unit/university discovery queries.
 * ===========================================================================
 * Server-side data accessors for anonymous public discovery. Uses the typed
 * Supabase server client (cookie-based) — falls back to anon access when no
 * session is present. RLS enforces:
 *   - properties_select_published_anon  → only status='published'
 *   - units_select_published_anon       → only units of published properties
 *   - property_images_select_anon       → only images of published properties
 *   - unit_images_select_anon           → only images of units in published properties
 *   - property_facilities_select_anon   → same
 *   - unit_facilities_select_anon       → same
 *   - universities/states/cities/neighbourhoods/campuses_select_anon → all rows
 *
 * NO service-role access. NO private ownership or agent data. Public property
 * verification status is included so listings never appear verified by inference.
 * The output is shaped to the existing PropertySummary interface so
 * legacy frontend components continue to render without changes.
 */
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { buildCloudinaryUrl } from "@/lib/cloudinary/url";
import type { ImageTransform } from "@/lib/cloudinary/types";

// ---------------------------------------------------------------------------
// Public types — match what the legacy frontend expects
// ---------------------------------------------------------------------------

export interface PublicPropertyImage {
  id: string;
  public_url: string;
  alt_text: string;
  position: number;
  is_cover: boolean;
}

export interface PublicPropertySummary {
  id: string;
  slug: string | null;
  name: string;
  description: string | null;
  type: string;
  status: string;
  verification_status: string;
  // city/state resolved via JOIN
  city: string | null;
  state: string | null;
  neighbourhood: string | null;
  university_id: string | null;
  university_name: string | null;
  university_short_name: string | null;
  university_slug: string | null;
  public_address_line: string | null;
  lat: number | null;
  lng: number | null;
  // derived from units
  price_from_kobo: number;
  price_to_kobo: number;
  total_units: number;
  available_units: number;
  // joined
  property_images: PublicPropertyImage[];
  property_facilities: { facility: string }[];
  created_at: string;
  updated_at: string;
}

export interface PublicPropertyDetail extends PublicPropertySummary {
  house_rules: string | null;
}

export interface PublicUnitSummary {
  id: string;
  property_id: string;
  name: string;
  unit_type: string;
  status: string;
  capacity: number;
  rent_kobo: number;
  caution_fee_kobo: number;
  legal_fee_kobo: number;
  available_from: string | null;
  unit_facilities: { facility: string }[];
  unit_images: PublicPropertyImage[];
  // derived fields for legacy compatibility
  bedrooms: number;
  bathrooms: number;
  has_balcony: boolean;
  has_window: boolean;
  size_sqm: number | null;
  furnishing: string;
  rental_period: string;
  caution_deposit_kobo: number | null;
  booking_terms: string | null;
}

export interface PublicUniversitySummary {
  id: string;
  name: string;
  short_name: string | null;
  slug: string | null;
  type: string;
  city: string | null;
  state: string | null;
  total_listings: number;
}

export interface PublicLocationNode {
  id: string;
  name: string;
  type: "state" | "city" | "neighbourhood";
  parent_id: string | null;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface RawPropertyImage {
  id: string;
  cloudinary_public_id: string | null;
  storage_path: string | null;
  display_order: number;
  is_cover: boolean;
  format: string | null;
}

interface RawUnitImage {
  id: string;
  cloudinary_public_id: string | null;
  storage_path: string | null;
  display_order: number;
  is_cover: boolean;
  format: string | null;
}

const POSTGREST_FILTER_CHARS = new Set([",", ".", "*", "(", ")", "?", "%", ":", "\\", '"']);

function sanitizePostgrestSearch(value: string): string {
  return [...value].map((character) => POSTGREST_FILTER_CHARS.has(character) ? " " : character).join("").trim();
}

function imageUrl(
  row: RawPropertyImage | RawUnitImage,
  transform?: ImageTransform,
): string {
  if (row.cloudinary_public_id) {
    return buildCloudinaryUrl(row.cloudinary_public_id, transform);
  }
  if (row.storage_path && /^https?:\/\//.test(row.storage_path)) {
    return row.storage_path;
  }
  return "";
}

function adaptPropertyImage(row: RawPropertyImage): PublicPropertyImage {
  return {
    id: row.id,
    public_url: imageUrl(row),
    alt_text: "",
    position: row.display_order,
    is_cover: row.is_cover,
  };
}

function adaptUnitImage(row: RawUnitImage): PublicPropertyImage {
  return {
    id: row.id,
    public_url: imageUrl(row),
    alt_text: "",
    position: row.display_order,
    is_cover: row.is_cover,
  };
}

// ---------------------------------------------------------------------------
// Public query: property listing (paginated, filtered)
// ---------------------------------------------------------------------------

export interface PropertyListParams {
  q?: string;
  universityId?: string;
  neighbourhoodId?: string;
  stateId?: string;
  cityId?: string;
  propertyType?: string;
  minPriceKobo?: number;
  maxPriceKobo?: number;
  facilities?: string[];
  sortBy?: "newest" | "price_asc" | "price_desc";
  page?: number;
  pageSize?: number;
  premiumOnly?: boolean;
}

export interface PropertyListResult {
  items: PublicPropertySummary[];
  total: number;
}

export async function listPublicProperties(
  params: PropertyListParams,
): Promise<PropertyListResult> {
  const supabase = await createClient();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 20));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("properties")
    .select(
      `
      id, slug, name, description, property_type, status, verification_status, lat, lng, address,
      university_id, neighbourhood_id, city_id, state_id, created_at, updated_at,
      universities!inner ( id, name, short_name, slug ),
      states!inner ( id, name ),
      cities ( id, name ),
      neighbourhoods ( id, name ),
      property_images ( id, cloudinary_public_id, storage_path, display_order, is_cover, format ),
      property_facilities ( facility )
    `,
      { count: "exact" },
    )
    // Only properties with a non-null slug are reachable via the public
    // detail page (/properties/[slug]). Properties without a slug are
    // typically test/seed rows (e.g., "Test Gardens Lodge", "RLTestProp",
    // "AgentPropA/B", "PropB") inserted by integration tests with no slug.
    // Filtering them out hides test contamination from production visitors
    // AND prevents the property card from linking to /properties/undefined.
    .not("slug", "is", null)
    .eq("status", "published")
    .eq("verification_status", "approved");

  let premiumPriority = new Map<string, number>();
  if (params.premiumOnly) {
    const now = new Date().toISOString();
    const { data: promotions, error: promotionError } = await supabase
      .from("property_promotions")
      .select("property_id, priority")
      .eq("placement", "homepage_sponsored")
      .eq("status", "active")
      .lte("starts_at", now)
      .gt("ends_at", now)
      .order("priority", { ascending: false })
      .order("starts_at", { ascending: true })
      .limit(pageSize);
    if (promotionError) throw new Error("Premium property placement query failed");
    const promotionRows = promotions ?? [];
    if (promotionRows.length === 0) return { items: [], total: 0 };
    premiumPriority = new Map(promotionRows.map((row: { property_id: string; priority: number }) => [row.property_id, row.priority]));
    query = query.in("id", promotionRows.map((row: { property_id: string }) => row.property_id));
  }

  if (params.q) {
    const q = sanitizePostgrestSearch(params.q);
    query = query.or(
      `name.ilike.%${q}%,description.ilike.%${q}%,address.ilike.%${q}%`,
    );
  }
  if (params.universityId) query = query.eq("university_id", params.universityId);
  if (params.neighbourhoodId) query = query.eq("neighbourhood_id", params.neighbourhoodId);
  if (params.stateId) query = query.eq("state_id", params.stateId);
  if (params.cityId) query = query.eq("city_id", params.cityId);
  if (params.propertyType) query = query.eq("property_type", params.propertyType);

  query = query.order("created_at", { ascending: false }).range(from, to);

  const { data, error, count } = await query;
  if (error) {
    throw new Error("Public property listing query failed");
  }

  const propertyIds = (data ?? []).map((p: { id: string }) => p.id);
  let unitsByProperty: Record<string, { rent_kobo: number; status: string }[]> = {};
  if (propertyIds.length > 0) {
    const { data: unitsRows, error: unitsError } = await supabase
      .from("units")
      .select("property_id, rent_kobo, status")
      .in("property_id", propertyIds);
    if (unitsError) throw new Error("Public property unit summary query failed");
    unitsByProperty = (unitsRows ?? []).reduce(
      (acc: Record<string, { rent_kobo: number; status: string }[]>, u: { property_id: string; rent_kobo: number; status: string }) => {
        (acc[u.property_id] ??= []).push({ rent_kobo: u.rent_kobo, status: u.status });
        return acc;
      },
      {} as Record<string, { rent_kobo: number; status: string }[]>,
    );
  }

  let items = (data ?? []).map((p: any) => {
    const units = unitsByProperty[p.id] ?? [];
    const rents = units.map((u) => u.rent_kobo).sort((a, b) => a - b);
    const availableUnits = units.filter((u) => u.status === "available").length;
    return adaptPropertyRow(p, {
      price_from_kobo: rents[0] ?? 0,
      price_to_kobo: rents[rents.length - 1] ?? 0,
      total_units: units.length,
      available_units: availableUnits,
    });
  });

  if (params.minPriceKobo !== undefined) {
    items = items.filter((p) => p.price_from_kobo >= params.minPriceKobo!);
  }
  if (params.maxPriceKobo !== undefined) {
    items = items.filter((p) => p.price_from_kobo <= params.maxPriceKobo!);
  }
  if (params.facilities && params.facilities.length > 0) {
    items = items.filter((p) => {
      const propFacs = p.property_facilities.map((f) => f.facility);
      return params.facilities!.every((f) => propFacs.includes(f));
    });
  }

  if (params.premiumOnly) {
    items.sort((a, b) => (premiumPriority.get(b.id) ?? 0) - (premiumPriority.get(a.id) ?? 0));
  }

  // price_asc / price_desc sorting applied client-side on the fetched page
  // (PostgREST cannot order by an aggregate of a related table directly).
  if (params.sortBy === "price_asc") {
    items.sort((a, b) => a.price_from_kobo - b.price_from_kobo);
  } else if (params.sortBy === "price_desc") {
    items.sort((a, b) => b.price_from_kobo - a.price_from_kobo);
  }

  return { items, total: count ?? 0 };
}

// ---------------------------------------------------------------------------
// Public query: single property by slug
// ---------------------------------------------------------------------------

export async function getPublicPropertyBySlug(
  slug: string,
): Promise<PublicPropertyDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .select(
      `
      id, slug, name, description, property_type, status, verification_status, lat, lng, address,
      house_rules, university_id, neighbourhood_id, city_id, state_id,
      created_at, updated_at,
      universities!inner ( id, name, short_name, slug ),
      states!inner ( id, name ),
      cities ( id, name ),
      neighbourhoods ( id, name ),
      property_images ( id, cloudinary_public_id, storage_path, display_order, is_cover, format ),
      property_facilities ( facility )
    `,
    )
    .eq("slug", slug)
    .eq("status", "published")
    .eq("verification_status", "approved")
    .maybeSingle();

  if (error) throw new Error("Public property detail query failed");
  if (!data) return null;

  const { data: unitsRows, error: unitsError } = await supabase
    .from("units")
    .select("rent_kobo, status")
    .eq("property_id", data.id);
  if (unitsError) throw new Error("Public property unit summary query failed");
  const rents = (unitsRows ?? []).map((u: { rent_kobo: number }) => u.rent_kobo).sort((a, b) => a - b);
  const availableUnits = (unitsRows ?? []).filter((u: { status: string }) => u.status === "available").length;

  const adapted = adaptPropertyRow(data, {
    price_from_kobo: rents[0] ?? 0,
    price_to_kobo: rents[rents.length - 1] ?? 0,
    total_units: (unitsRows ?? []).length,
    available_units: availableUnits,
  });
  return { ...adapted, house_rules: (data as { house_rules?: string | null }).house_rules ?? null };
}

// ---------------------------------------------------------------------------
// Public query: units for a property
// ---------------------------------------------------------------------------

export async function listPublicUnitsForProperty(
  propertyId: string,
): Promise<PublicUnitSummary[]> {
  const supabase = await createClient();
  // RLS hides unpublished properties from anon/non-admin readers; the units
  // query below also returns nothing if the parent is not published.
  const { data: prop, error: propertyError } = await supabase
    .from("properties")
    .select("id")
    .eq("id", propertyId)
    .maybeSingle();
  if (propertyError) throw new Error("Public property availability query failed");
  if (!prop) return [];

  const { data, error } = await supabase
    .from("units")
    .select(
      `
      id, property_id, name, unit_type, status, capacity, rent_kobo,
      caution_fee_kobo, legal_fee_kobo, available_from,
      unit_facilities ( facility ),
      unit_images ( id, cloudinary_public_id, storage_path, display_order, is_cover, format )
    `,
    )
    .eq("property_id", propertyId)
    .order("name", { ascending: true });

  if (error) throw new Error("Public unit list query failed");
  return (data ?? []).map((u: any) => adaptUnitRow(u));
}

// ---------------------------------------------------------------------------
// Public query: universities (with listing counts)
// ---------------------------------------------------------------------------

export async function listPublicUniversities(params?: {
  q?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: PublicUniversitySummary[]; total: number }> {
  const supabase = await createClient();
  const page = Math.max(1, params?.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params?.pageSize ?? 50));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("universities")
    .select(
      `id, name, short_name, slug, type, state_id, city_id,
       states!inner ( id, name ),
       cities ( id, name )`,
      { count: "exact" },
    );

  if (params?.q) {
    const q = sanitizePostgrestSearch(params.q);
    query = query.or(`name.ilike.%${q}%,short_name.ilike.%${q}%`);
  }
  query = query.order("name").range(from, to);

  const { data, error, count } = await query;
  if (error) throw new Error("Public university list query failed");
  if (!data) return { items: [], total: 0 };

  const uniIds = (data ?? []).map((u: { id: string }) => u.id);
  let listingCounts: Record<string, number> = {};
  if (uniIds.length > 0) {
    // Only count properties that have a slug (i.e., are actually reachable
    // from the public listing). Test/seed properties without slugs would
    // otherwise inflate the "listings" count shown on /universities.
    const { data: propRows, error: propertyCountError } = await supabase
      .from("properties")
      .select("university_id")
      .in("university_id", uniIds)
      .not("slug", "is", null)
      .eq("status", "published")
      .eq("verification_status", "approved");
    if (propertyCountError) throw new Error("Public university listing-count query failed");
    listingCounts = (propRows ?? []).reduce(
      (acc: Record<string, number>, p: { university_id: string | null }) => {
        if (p.university_id) acc[p.university_id] = (acc[p.university_id] ?? 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );
  }

  const items = (data ?? []).map((u: any) => ({
    id: u.id,
    name: u.name,
    short_name: u.short_name,
    slug: u.slug,
    type: u.type,
    city: u.cities?.name ?? null,
    state: u.states?.name ?? null,
    total_listings: listingCounts[u.id] ?? 0,
  }));

  return { items, total: count ?? 0 };
}

// ---------------------------------------------------------------------------
// Public query: location hierarchy (states → cities → neighbourhoods)
// ---------------------------------------------------------------------------

export async function listPublicLocations(params?: {
  stateId?: string;
  cityId?: string;
  type?: "state" | "city" | "neighbourhood";
}): Promise<PublicLocationNode[]> {
  const supabase = await createClient();
  const type = params?.type;
  const out: PublicLocationNode[] = [];

  if (!type || type === "state") {
    const { data, error } = await supabase
      .from("states")
      .select("id, name")
      .order("name");
    if (error) throw new Error("Public state list query failed");
    for (const s of data ?? []) {
      out.push({ id: s.id, name: s.name, type: "state", parent_id: null });
    }
  }
  if (!type || type === "city") {
    let q = supabase.from("cities").select("id, name, state_id").order("name");
    if (params?.stateId) q = q.eq("state_id", params.stateId);
    const { data, error } = await q;
    if (error) throw new Error("Public city list query failed");
    for (const c of data ?? []) {
      out.push({ id: c.id, name: c.name, type: "city", parent_id: c.state_id });
    }
  }
  if (!type || type === "neighbourhood") {
    let q = supabase
      .from("neighbourhoods")
      .select("id, name, city_id")
      .order("name");
    if (params?.cityId) q = q.eq("city_id", params.cityId);
    const { data, error } = await q;
    if (error) throw new Error("Public neighbourhood list query failed");
    for (const n of data ?? []) {
      out.push({ id: n.id, name: n.name, type: "neighbourhood", parent_id: n.city_id });
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Row adapters
// ---------------------------------------------------------------------------

interface PropertyDerived {
  price_from_kobo: number;
  price_to_kobo: number;
  total_units: number;
  available_units: number;
}

function adaptPropertyRow(p: any, derived: PropertyDerived): PublicPropertySummary {
  const images: PublicPropertyImage[] = (p.property_images ?? [])
    .map(adaptPropertyImage)
    .sort((a: PublicPropertyImage, b: PublicPropertyImage) => {
      if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1;
      return a.position - b.position;
    });

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description ?? null,
    type: p.property_type,
    status: p.status,
    verification_status: p.verification_status ?? "not_submitted",
    city: p.cities?.name ?? null,
    state: p.states?.name ?? null,
    neighbourhood: p.neighbourhoods?.name ?? null,
    university_id: p.university_id,
    university_name: p.universities?.name ?? null,
    university_short_name: p.universities?.short_name ?? null,
    university_slug: p.universities?.slug ?? null,
    public_address_line: p.address ?? null,
    lat: p.lat ? Number(p.lat) : null,
    lng: p.lng ? Number(p.lng) : null,
    price_from_kobo: derived.price_from_kobo,
    price_to_kobo: derived.price_to_kobo,
    total_units: derived.total_units,
    available_units: derived.available_units,
    property_images: images,
    property_facilities: (p.property_facilities ?? []).map((f: { facility: string }) => ({ facility: f.facility })),
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

function adaptUnitRow(u: any): PublicUnitSummary {
  const images: PublicPropertyImage[] = (u.unit_images ?? [])
    .map(adaptUnitImage)
    .sort((a: PublicPropertyImage, b: PublicPropertyImage) => {
      if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1;
      return a.position - b.position;
    });

  return {
    id: u.id,
    property_id: u.property_id,
    name: u.name,
    unit_type: u.unit_type,
    status: u.status,
    capacity: u.capacity,
    rent_kobo: u.rent_kobo,
    caution_fee_kobo: u.caution_fee_kobo,
    legal_fee_kobo: u.legal_fee_kobo,
    available_from: u.available_from ?? null,
    unit_facilities: (u.unit_facilities ?? []).map((f: { facility: string }) => ({ facility: f.facility })),
    unit_images: images,
    bedrooms: 0,
    bathrooms: 0,
    has_balcony: false,
    has_window: false,
    size_sqm: null,
    furnishing: "unfurnished",
    rental_period: "annual",
    caution_deposit_kobo: u.caution_fee_kobo,
    booking_terms: null,
  };
}
