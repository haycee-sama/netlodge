/**
 * GET /api/v1/agent/properties — list assigned properties.
 * PATCH /api/v1/agent/properties/[id] — update property listing within scope.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { paginationQuerySchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

// L-1: reuse paginationQuerySchema (accepts legacy per_page, max 100) instead
// of inline per_page (max 50). No extra fields, so the base schema suffices.
const querySchema = paginationQuerySchema;

/** GET /api/v1/agent/properties — properties with active, approved assignments. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.properties.read_assigned");
    const rl = await enforceRateLimit(`${profileId}:agent:properties:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    // M-S8: an invalid query must be rejected (400), not silently reported as
    // an empty success.
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    // L-1: honor the legacy per_page alias when present.
    const page = parsed.data.page;
    const perPage = parsed.data.per_page ?? parsed.data.perPage;
    const supabase = await createTypedClient();
    const { data: assignments, error: asgErr } = await supabase
      .from("property_agent_assignments")
      .select("property_id, scope")
      .eq("agent_user_id", profileId)
      .eq("status", "approved")
      .gte("starts_at", new Date().toISOString().split("T")[0]);
    // M-S8: a DB error on the assignments read must NOT be reported as empty.
    if (asgErr) {
      console.error("[agent/properties] assignments query failed", { code: asgErr.code, message: asgErr.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    const propIds = (assignments ?? []).map(a => a.property_id);
    if (propIds.length === 0) return ok([], { pagination: { page: page, perPage: perPage, total: 0 } });
    const from = (page - 1) * perPage;
    const { data, count, error } = await supabase
      .from("properties")
      .select("id, name, description, property_type, status, address, published_at, universities(name), cities(name)", { count: "exact" })
      .in("id", propIds)
      .order("published_at", { ascending: false })
      .range(from, from + perPage - 1);
    if (error) {
      console.error("[agent/properties] properties query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(
      (data ?? []).map(p => ({
        id: p.id, name: p.name, description: p.description,
        property_type: p.property_type, status: p.status, address: p.address,
        published_at: p.published_at, university: p.universities?.name ?? null, city: p.cities?.name ?? null,
      })),
      { pagination: { page: page, perPage: perPage, total: count ?? 0 } },
    );
  });
}
