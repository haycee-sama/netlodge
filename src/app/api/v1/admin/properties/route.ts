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
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { sanitizePostgrestIlike } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

// Allowlists derived from the DB enum types / CHECK constraints
// (public.property_status; properties_verification_status_check — migration 0112).
const propertyStatusSchema = z.enum([
  "draft", "pending_verification", "verified", "rejected", "published",
  "unpublished", "archived", "suspended",
]);
const verificationStatusSchema = z.enum([
  "not_submitted", "pending", "under_review", "approved", "rejected", "resubmission_required",
]);

const querySchema = z.object({
  status: propertyStatusSchema.optional(),
  verification_status: verificationStatusSchema.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf(
      "operations.properties.read_all",
      "admin.properties.manage_all",
    );
    const rl = await enforceRateLimit(`${profileId}:admin:properties:list`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const { status, verification_status, search, page, per_page } = parsed.data;

    const supabase = await createTypedClient();
    const from = (page - 1) * per_page;
    let query = supabase
      .from("properties")
      .select(`
        id, name, slug, status, verification_status, property_type,
        created_at, updated_at,
        property_ownerships!inner(landlord_user_id, is_primary_owner)
      `, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + per_page - 1);

    if (status) query = query.eq("status", status);
    if (verification_status) query = query.eq("verification_status", verification_status);
    if (search) {
      // Escape PostgREST filter-grammar + ILIKE wildcard metacharacters so the
      // search value cannot alter the .or() filter structure (audit H-I2).
      const s = sanitizePostgrestIlike(search);
      query = query.or(`name.ilike.%${s}%,slug.ilike.%${s}%`);
    }

    const { data, count, error } = await query;
    if (error) { console.error("[admin/properties] list query failed", { code: error.code, message: error.message }); return ok([], { pagination: { page, perPage: per_page, total: 0 } }); }
    return ok(data ?? [], { pagination: { page, perPage: per_page, total: count ?? 0 } });
  });
}
