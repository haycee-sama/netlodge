/**
 * Server-side property data access for Server Components.
 * ===========================================================================
 * Phase 5.7 — migrated from legacy schema to the rebuilt schema.
 *
 * This module is now a thin re-export layer over `@/lib/public/property-queries`,
 * which is the single source of truth for public property/unit/university
 * discovery queries. Both Server Components and the `/api/public/*` endpoints
 * share the same query logic.
 *
 * The function names and return shapes are preserved so existing callers
 * (home page, property detail, universities pages, university detail page)
 * continue to render without UI changes. The `PropertyWithRelations`-shaped
 * output is produced by adapters in property-queries.ts.
 *
 * NOT used: service-role / admin client. All reads go through the typed
 * cookie-based server client, which falls back to anon access for
 * unauthenticated visitors. RLS enforces publication filtering.
 */
import "server-only";
import {
  listPublicProperties,
  getPublicPropertyBySlug,
  listPublicUniversities,
  listPublicLocations,
  type PublicPropertySummary,
  type PublicPropertyDetail,
  type PublicUniversitySummary,
  type PublicLocationNode,
} from "@/lib/public/property-queries";
// Type-only import from the client module — types are erased at compile time,
// so there's no runtime coupling between server and client bundles.
import type { PropertyWithRelations } from "@/lib/supabase/property-service";
import { buildCloudinaryUrl } from "@/lib/cloudinary/url";

// ---------------------------------------------------------------------------
// Types (re-exported for callers)
// ---------------------------------------------------------------------------

export interface HomepageStats {
  publishedProperties: number;
  universities: number;
  neighbourhoods: number;
  availableRooms: number;
  totalBookings: number;
}

export interface UniversitySummary {
  id: string;
  name: string;
  short_name: string;
  slug: string;
  city: string;
  state: string;
  description: string | null;
  totalListings: number;
}

export interface NeighbourhoodSummary {
  id: string;
  name: string;
  city: string;
  state: string;
}

export interface PropertySummary {
  id: string;
  slug: string | null;
  name: string;
  type: string;
  status: string;
  city: string | null;
  state: string | null;
  public_address_line: string | null;
  price_from_kobo: number;
  total_units: number;
  available_units: number;
  description: string | null;
  university_id: string | null;
}

// ---------------------------------------------------------------------------
// Module-level cache for homepage stats (5-minute TTL)
// ---------------------------------------------------------------------------

let cachedStats: { data: HomepageStats; timestamp: number } | null = null;
const STATS_CACHE_TTL = 300_000;

/**
 * Homepage stats — derived from public discovery queries.
 * NOTE: `totalBookings` is always 0 in Phase 5.7 — bookings are out of scope
 * (no bookings table in the new schema yet). `neighbourhoods` counts all
 * neighbourhood rows (RLS allows anon to read all).
 */
export async function fetchHomepageStatsServer(): Promise<{
  data: HomepageStats | null;
  error: string | null;
}> {
  if (cachedStats && Date.now() - cachedStats.timestamp < STATS_CACHE_TTL) {
    return { data: cachedStats.data, error: null };
  }

  try {
    // Count published properties and available rooms for the homepage.
    const { items: properties, total: publishedProperties } = await listPublicProperties({
      page: 1, pageSize: 50,
    });
    // Count available rooms across the fetched page; if there are more than 50
    // published properties, this undercounts — but for the homepage stat it's
    // an acceptable approximation. A future optimisation would add a dedicated
    // count RPC.
    const availableRooms = properties.reduce((sum, p) => sum + (p.available_units ?? 0), 0);

    const { total: universities } = await listPublicUniversities({ page: 1, pageSize: 100 });

    // Neighbourhoods: count via locations API
    const locations = await listPublicLocations({ type: "neighbourhood" });

    const stats: HomepageStats = {
      publishedProperties,
      universities,
      neighbourhoods: locations.length,
      availableRooms,
      totalBookings: 0, // bookings out of scope for Phase 5.7
    };

    cachedStats = { data: stats, timestamp: Date.now() };
    return { data: stats, error: null };
  } catch (err) {
    if (cachedStats) {
      return { data: cachedStats.data, error: null };
    }
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch homepage stats",
    };
  }
}

export function invalidateHomepageStatsCache(): void {
  cachedStats = null;
}

// ---------------------------------------------------------------------------
// Universities — adapted to legacy shape
// ---------------------------------------------------------------------------

export async function fetchUniversitiesServer(): Promise<{
  data: UniversitySummary[] | null;
  error: string | null;
}> {
  try {
    const { items } = await listPublicUniversities({ page: 1, pageSize: 100 });
    const out: UniversitySummary[] = items.map((u: PublicUniversitySummary) => ({
      id: u.id,
      name: u.name,
      short_name: u.short_name ?? "",
      slug: u.slug ?? "",
      city: u.city ?? "",
      state: u.state ?? "",
      description: null, // not stored in new schema
      totalListings: u.total_listings,
    }));
    return { data: out, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch universities",
    };
  }
}

// ---------------------------------------------------------------------------
// Neighbourhoods — adapted to legacy shape
// ---------------------------------------------------------------------------

export async function fetchNeighbourhoodsServer(
  universityId?: string,
): Promise<{ data: NeighbourhoodSummary[] | null; error: string | null }> {
  try {
    if (universityId) {
      // Neighbourhoods belong to cities, not directly to universities.
      // Resolve the university's city and return only that city's areas.
      const { items } = await listPublicUniversities({ id: universityId, page: 1, pageSize: 1 });
      const university = items[0];
      if (!university?.city_id) return { data: [], error: null };
      const nodes = await listPublicLocations({ type: "neighbourhood", cityId: university.city_id });
      return {
        data: nodes.map((node: PublicLocationNode) => ({
          id: node.id,
          name: node.name,
          city: university.city ?? "",
          state: university.state ?? "",
        })),
        error: null,
      };
    }

    const nodes = await listPublicLocations({ type: "neighbourhood" });
    const cities = await listPublicLocations({ type: "city" });
    const states = await listPublicLocations({ type: "state" });
    const cityById = new Map(cities.map((c) => [c.id, c]));
    const stateById = new Map(states.map((s) => [s.id, s]));
    const out: NeighbourhoodSummary[] = nodes.map((n: PublicLocationNode) => {
      const city = cityById.get(n.parent_id ?? "");
      const state = city ? stateById.get(city.parent_id ?? "") : null;
      return {
        id: n.id,
        name: n.name,
        city: city?.name ?? "",
        state: state?.name ?? "",
      };
    });
    return { data: out, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch neighbourhoods",
    };
  }
}

// ---------------------------------------------------------------------------
// Properties — listing and by-slug
// ---------------------------------------------------------------------------

export async function fetchPropertiesServer(params: {
  universityId?: string;
  page?: number;
  pageSize?: number;
  premiumOnly?: boolean;
}): Promise<{ data: PropertyWithRelations[] | null; error: string | null }> {
  try {
    const { items } = await listPublicProperties({
      universityId: params.universityId,
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 20,
      premiumOnly: params.premiumOnly,
    });
    // Adapt PublicPropertySummary → legacy PropertyWithRelations shape so
    // existing UI components (HomeFeaturedSection, HomeFreshCarouselSection,
    // PropertyCardAdapter) continue to render without changes.
    const out: PropertyWithRelations[] = items.map((p: PublicPropertySummary) => ({
      id: p.id,
      slug: p.slug ?? "",
      landlord_id: "", // never exposed publicly
      name: p.name,
      description: p.description ?? "",
      type: p.type,
      status: p.status,
      verification_status: p.verification_status ?? "not_submitted",
      city: p.city ?? "",
      state: p.state ?? "",
      neighbourhood_id: null, // legacy field — new schema uses city_id/state_id
      university_id: p.university_id ?? null,
      public_address_line: p.public_address_line ?? "",
      private_address_line: "",
      latitude: p.lat,
      longitude: p.lng,
      total_floors: 0, // not in new schema
      total_units: p.total_units,
      available_units: p.available_units,
      occupied_units: 0, // not separately tracked in the new schema (computed client-side)
      held_units: 0, // not separately tracked
      price_from_kobo: p.price_from_kobo,
      price_to_kobo: p.price_to_kobo,
      created_at: p.created_at,
      updated_at: p.updated_at,
      property_images: p.property_images.map((img) => ({
        id: img.id,
        public_url: img.public_url,
        storage_path: "",
        alt_text: img.alt_text,
        position: img.position,
      })),
      property_facilities: p.property_facilities,
      universities: p.university_name
        ? {
            id: p.university_id ?? "",
            name: p.university_name,
            short_name: p.university_short_name ?? "",
            slug: p.university_slug ?? "",
          }
        : null,
      neighbourhoods: p.neighbourhood
        ? { id: "", name: p.neighbourhood, slug: "" }
        : null,
    }));
    return { data: out, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch properties",
    };
  }
}

/**
 * Fetch a single published property by slug for server-side rendering.
 * Used by generateMetadata on /properties/[slug]. Returns only public fields.
 */
export async function fetchPropertyBySlugServer(
  slug: string,
): Promise<{
  data: {
    name: string;
    slug: string | null;
    city: string | null;
    state: string | null;
    public_address_line: string | null;
    description: string | null;
    type: string;
  } | null;
  error: string | null;
}> {
  try {
    const property = await getPublicPropertyBySlug(slug);
    if (!property) {
      return { data: null, error: null };
    }
    return {
      data: {
        name: property.name,
        slug: property.slug,
        city: property.city,
        state: property.state,
        public_address_line: property.public_address_line,
        description: property.description,
        type: property.type,
      },
      error: null,
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch property",
    };
  }
}

// ---------------------------------------------------------------------------
// Testimonials — Phase 5.7: the testimonials table does not exist in the new
// schema. Returns an empty list. A future phase can re-introduce testimonials
// if desired; for now, the homepage gracefully renders without them.
// ---------------------------------------------------------------------------

export interface Testimonial {
  id: string;
  authorName: string;
  authorRole: string;
  authorUniversity: string | null;
  authorLevel: string | null;
  quote: string;
  rating: number | null;
  displayOrder: number;
  createdAt: string;
}

export async function fetchPublishedTestimonialsServer(_limit: number = 6): Promise<{
  data: Testimonial[] | null;
  error: string | null;
}> {
  // Phase 5.7: no testimonials table in the new schema.
  return { data: [], error: null };
}
