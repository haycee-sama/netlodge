/**
 * Server-side property data access for Server Components.
 * Uses the admin (service-role) client to bypass anon GRANT restrictions
 * (F-10 fix blocks anon SELECT on properties). Sensitive columns are
 * stripped from the response before returning to the client.
 */

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Columns to strip from public-facing responses (F-10/F-14 fix). */
const SENSITIVE_COLS = [
  "private_address_line", "landlord_id", "latitude", "longitude",
  "available_units", "occupied_units", "held_units",
];

/** Remove sensitive columns from a property object. */
function stripSensitive<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row };
  for (const col of SENSITIVE_COLS) delete out[col];
  return out;
}

/**
 * Server-side caching wrapper for homepage stats.
 * Uses a module-level cache with a 5-minute TTL to avoid running 5
 * parallel count queries on every homepage load.
 *
 * The admin client (service-role) is used because it doesn't need
 * cookies — so caching at the module level is safe (no request-context
 * dependency).
 */

// Module-level cache for homepage stats (5-minute TTL)
let cachedStats: { data: HomepageStats; timestamp: number } | null = null;
const STATS_CACHE_TTL = 300_000; // 5 minutes in milliseconds

export async function fetchHomepageStatsServer(): Promise<{
  data: HomepageStats | null;
  error: string | null;
}> {
  // Return cached stats if still fresh
  if (cachedStats && Date.now() - cachedStats.timestamp < STATS_CACHE_TTL) {
    return { data: cachedStats.data, error: null };
  }

  try {
    const admin = createAdminClient();

    const [
      { count: verifiedProperties },
      { count: universities },
      { count: neighbourhoods },
      { count: availableRooms },
      { count: totalBookings },
    ] = await Promise.all([
      admin.from("properties").select("*", { count: "exact", head: true }).eq("status", "verified").eq("verification_status", "approved"),
      admin.from("universities").select("*", { count: "exact", head: true }).eq("active", true),
      admin.from("neighbourhoods").select("*", { count: "exact", head: true }).eq("active", true),
      admin.from("rentable_units").select("*", { count: "exact", head: true }).eq("status", "available"),
      admin.from("bookings").select("*", { count: "exact", head: true }).in("status", ["confirmed", "active", "completed"]),
    ]);

    const stats: HomepageStats = {
      verifiedProperties: verifiedProperties ?? 0,
      universities: universities ?? 0,
      neighbourhoods: neighbourhoods ?? 0,
      availableRooms: availableRooms ?? 0,
      totalBookings: totalBookings ?? 0,
    };

    // Cache the result
    cachedStats = { data: stats, timestamp: Date.now() };

    return { data: stats, error: null };
  } catch (err) {
    // Return stale cache if available (better than nothing)
    if (cachedStats) {
      return { data: cachedStats.data, error: null };
    }
    return { data: null, error: err instanceof Error ? err.message : "Failed to fetch homepage stats" };
  }
}

/** Force-refresh the homepage stats cache (called after property/booking mutations). */
export function invalidateHomepageStatsCache(): void {
  cachedStats = null;
}

export interface UniversitySummary {
  id: string;
  name: string;
  short_name: string;
  slug: string;
  city: string;
  state: string;
  description: string | null;
}

export async function fetchUniversitiesServer(): Promise<{
  data: UniversitySummary[] | null;
  error: string | null;
}> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("universities")
      .select("id, name, short_name, slug, city, state, description")
      .eq("active", true)
      .order("name");

    if (error) return { data: null, error: error.message };

    // Fetch property counts per university
    const { data: propCounts } = await admin
      .from("properties")
      .select("university_id")
      .eq("status", "verified")
      .eq("verification_status", "approved");

    const countMap: Record<string, number> = {};
    for (const p of propCounts ?? []) {
      if (p.university_id) countMap[p.university_id] = (countMap[p.university_id] ?? 0) + 1;
    }

    const universities = (data ?? []).map((u: any) => ({
      ...u,
      totalListings: countMap[u.id] ?? 0,
    }));

    return { data: universities as UniversitySummary[], error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch universities",
    };
  }
}

export interface NeighbourhoodSummary {
  id: string;
  name: string;
  slug: string;
  average_annual_rent_kobo: number | null;
  walking_minutes_to_campus: number | null;
  city: string;
  state: string;
}

export async function fetchNeighbourhoodsServer(
  universityId?: string,
): Promise<{ data: NeighbourhoodSummary[] | null; error: string | null }> {
  try {
    const supabase = await createClient();
    let query = supabase
      .from("neighbourhoods")
      .select("id, name, slug, average_annual_rent_kobo, walking_minutes_to_campus, city, state")
      .eq("active", true);

    if (universityId) {
      query = query.eq("university_id", universityId);
    }

    const { data, error } = await query.order("name");
    if (error) return { data: null, error: error.message };
    return { data: data as NeighbourhoodSummary[], error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch neighbourhoods",
    };
  }
}

export interface PropertySummary {
  id: string;
  slug: string;
  name: string;
  type: string;
  status: string;
  verification_status: string;
  city: string;
  state: string;
  public_address_line: string;
  price_from_kobo: number;
  total_units: number;
  available_units: number;
  description: string;
  university_id: string | null;
}

export async function fetchPropertiesServer(params: {
  universityId?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ data: any[] | null; error: string | null }> {
  try {
    const admin = createAdminClient();
    let query = admin
      .from("properties")
      .select(`*, property_images(id, storage_path, public_url, alt_text, position), property_facilities(facility), universities(id, name, short_name, slug), neighbourhoods(id, name, slug)`)
      .eq("status", "verified")
      .eq("verification_status", "approved")
      .order("created_at", { ascending: false });

    if (params.universityId) {
      query = query.eq("university_id", params.universityId);
    }

    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    query = query.range(from, to);

    const { data, error } = await query;
    if (error) return { data: null, error: error.message };
    return { data: (data ?? []).map(stripSensitive), error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch properties",
    };
  }
}

/**
 * Fetch a single verified property by slug for server-side rendering
 * (used by generateMetadata on /properties/[slug]).
 * Returns only public fields — no landlord PII.
 */
export async function fetchPropertyBySlugServer(
  slug: string,
): Promise<{ data: { name: string; slug: string; city: string; state: string; public_address_line: string; description: string | null; type: string | null } | null; error: string | null }> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("properties")
      .select("name, slug, city, state, public_address_line, description, type")
      .eq("slug", slug)
      .eq("status", "verified")
      .eq("verification_status", "approved")
      .single();
    if (error) return { data: null, error: error.message };
    return { data: data as any, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch property",
    };
  }
}

// ---------------------------------------------------------------------------
// Homepage stats — real numbers from the database, never fabricated.
// ---------------------------------------------------------------------------

export interface HomepageStats {
  /** Count of verified, approved properties. */
  verifiedProperties: number;
  /** Count of active universities. */
  universities: number;
  /** Count of active neighbourhoods. */
  neighbourhoods: number;
  /** Count of available rentable units across all verified properties. */
  availableRooms: number;
  /** Count of confirmed bookings (all-time). */
  totalBookings: number;
}

// ---------------------------------------------------------------------------
// Testimonials — admin-managed, only approved + published shown publicly.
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

/**
 * Fetch approved + published testimonials for the public homepage.
 * Ordered by display_order ASC, then created_at DESC.
 * Limited to `limit` results (default 6).
 */
export async function fetchPublishedTestimonialsServer(limit: number = 6): Promise<{
  data: Testimonial[] | null;
  error: string | null;
}> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("testimonials")
      .select("id, author_name, author_role, author_university, author_level, quote, rating, display_order, created_at")
      .eq("status", "approved")
      .eq("published", true)
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) return { data: null, error: error.message };

    const testimonials = (data ?? []).map((t: any) => ({
      id: t.id,
      authorName: t.author_name,
      authorRole: t.author_role,
      authorUniversity: t.author_university,
      authorLevel: t.author_level,
      quote: t.quote,
      rating: t.rating,
      displayOrder: t.display_order,
      createdAt: t.created_at,
    }));

    return { data: testimonials, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to fetch testimonials",
    };
  }
}
