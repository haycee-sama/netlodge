import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { apiHandler } from "@/lib/api/handler";
import { paginationQuerySchema } from "@/lib/api/validation";
import { propertyCreateSchema as createPropertySchema } from "@/lib/api/route-schemas";

export const dynamic = "force-dynamic";

// The create-property schema is imported from the single source of truth in
// `@/lib/api/route-schemas`, shared with the OpenAPI registry. This guarantees
// the documented contract and the runtime validation cannot drift apart.
// Re-exported under a stable name so the identity regression test in
// `routes.test.ts` can assert the route uses the exact object reference the
// OpenAPI registry receives.
export { createPropertySchema as _openapi_propertyCreateSchema };

/** GET /api/v1/landlord/properties — list own properties. (apiHandler pilot) */
export const GET = apiHandler(
  {
    auth: "required",
    permission: "landlord.properties.read_own",
    rateLimit: { key: "landlord:properties:get", tier: "read" },
    // L-1: reuse paginationQuerySchema (accepts legacy per_page, max 100)
    // instead of inline Math.min(50, ...) parsing.
    querySchema: paginationQuerySchema,
  },
  async ({ user, query, supabase }) => {
    const { profileId } = user;
    const { page, perPage } = query as { page: number; perPage: number };
    const from = (page - 1) * perPage;
    const { data, count } = await supabase
      .from("property_ownerships")
      .select("property_id, ownership_share, is_primary_owner, assigned_at, properties(id, name, property_type, status, published_at, address, universities(name), cities(name))", { count: "exact" })
      .eq("landlord_user_id", profileId)
      .order("assigned_at", { ascending: false })
      .range(from, from + perPage - 1);
    return ok(
      (data ?? []).map((o) => ({ property_id: o.property_id, ownership_share: o.ownership_share, is_primary_owner: o.is_primary_owner, property: o.properties })),
      { pagination: { page, perPage, total: count ?? 0 } },
    );
  },
);

/** POST /api/v1/landlord/properties — create a property + ownership atomically.
 *  Uses the transactional SECURITY DEFINER RPC (migration 0024). No service-role
 *  client needed — the RPC runs as postgres and handles both INSERTs in one
 *  transaction with authorization checks inside. */
export function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.properties.create");
    const rl = await enforceRateLimit(`${profileId}:landlord:properties:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createPropertySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    // Call the transactional RPC — atomic property + ownership creation.
    // The RPC derives landlord_user_id from self_profile_id() (auth session),
    // verifies has_permission, creates property (draft) + ownership, and audits.
    const { data: propertyId, error } = await supabase.rpc("create_property_with_ownership", {
      p_name: parsed.data.name,
      p_property_type: parsed.data.property_type,
      p_description: parsed.data.description ?? undefined,
      p_university_id: parsed.data.university_id ?? undefined,
      p_state_id: parsed.data.state_id ?? undefined,
      p_city_id: parsed.data.city_id ?? undefined,
      p_neighbourhood_id: parsed.data.neighbourhood_id ?? undefined,
      p_address: parsed.data.address ?? undefined,
      p_house_rules: parsed.data.house_rules ?? undefined,
      p_contact_phone: parsed.data.contact_phone ?? undefined,
    });
    if (error || !propertyId) { console.error("[landlord/properties] create_property_with_ownership failed", { code: error?.code, message: error?.message }); return fail("internal_error", "Property creation failed"); }
    // Fetch the created property (RLS: owner can read own draft properties).
    const { data: prop } = await supabase
      .from("properties")
      .select("id, name, property_type, status, created_at")
      .eq("id", propertyId)
      .single();
    return created(prop);
  });
}
