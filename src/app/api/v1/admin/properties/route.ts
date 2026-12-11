/**
 * GET /api/v1/admin/properties — list all properties (admin view).
 * ===========================================================================
 * Phase 4: closes the gap from the audit — no top-level admin properties
 * list route existed. Operations/super admins had no API to browse all
 * properties across all landlords.
 *
 * Supports:
 *   ?status=published       — filter by property status
 *   ?verification_status=verified — filter by verification status
 *   ?search=...             — OR ilike on name/slug
 *   ?limit=20               — max 100
 *
 * Permission: operations.properties.read_all OR admin.properties.manage_all
 * (requirePermissionAnyOf — both roles can access).
 *
 * RLS: properties_select_published_anon (anon) OR admin override via
 * has_permission. The typed client carries the admin's JWT so RLS
 * returns all properties the admin is authorized to see.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf(
      "operations.properties.read_all",
      "admin.properties.manage_all",
    );
    const rl = await enforceRateLimit(`${profileId}:admin:properties:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const verificationStatus = url.searchParams.get("verification_status");
    const search = url.searchParams.get("search");
    const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "20", 10) || 20, 100);

    const supabase = await createTypedClient();
    let query = supabase
      .from("properties")
      .select(`
        id, name, slug, status, verification_status, property_type,
        created_at, updated_at,
        property_ownerships!inner(landlord_user_id, is_primary_owner)
      `, { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(limit);

    if (status) query = query.eq("status", status as any);
    if (verificationStatus) query = query.eq("verification_status", verificationStatus as any);
    if (search) query = query.or(`name.ilike.%${search}%,slug.ilike.%${search}%`);

    const { data, count, error } = await query;
    if (error) return ok([], { pagination: { page: 1, perPage: limit, total: 0 } });

    const rows = data ?? [];
    const promotionClient = supabase as any;
    const { data: promotions, error: promotionError } = rows.length
      ? await promotionClient
          .from("property_promotions")
          .select("property_id, status, starts_at, ends_at, created_at")
          .eq("placement", "homepage_sponsored")
          .in("property_id", rows.map((property: { id: string }) => property.id))
          .order("created_at", { ascending: false })
      : { data: [], error: null };
    if (promotionError) return ok(rows.map((property: any) => ({ ...property, is_premium: false, premium_placement_starts_at: null, premium_placement_ends_at: null })), { pagination: { page: 1, perPage: limit, total: count ?? rows.length } });

    const now = Date.now();
    const activeByProperty = new Map<string, { starts_at: string; ends_at: string }>();
    for (const promotion of promotions ?? []) {
      if (activeByProperty.has(promotion.property_id)) continue;
      if (promotion.status === "active" && new Date(promotion.starts_at).getTime() <= now && new Date(promotion.ends_at).getTime() > now) {
        activeByProperty.set(promotion.property_id, { starts_at: promotion.starts_at, ends_at: promotion.ends_at });
      }
    }

    return ok(rows.map((property: any) => {
      const active = activeByProperty.get(property.id);
      return {
        ...property,
        is_premium: Boolean(active),
        premium_placement_starts_at: active?.starts_at ?? null,
        premium_placement_ends_at: active?.ends_at ?? null,
      };
    }), { pagination: { page: 1, perPage: limit, total: count ?? rows.length } });
  });
}
