import { enforceRateLimit } from "@/lib/api/rate-limit";
import { paginationQuerySchema } from "@/lib/api/validation";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = paginationQuerySchema.extend({
  status: z.enum(["pending", "approved", "rejected", "expired", "revoked"]).optional(),
}).strict();

/** GET /api/v1/agent/assignments — list own assignments. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.assignments.read_own");
    const rl = await enforceRateLimit(`${profileId}:agent:assignments:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    // M-S8: an invalid query must be rejected (400), not silently reported as
    // an empty success.
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });

    // L-1: honor the legacy per_page alias when present.
    const page = parsed.data.page;
    const perPage = parsed.data.per_page ?? parsed.data.perPage;
    const supabase = await createTypedClient();
    const from = (page - 1) * perPage;
    let query = supabase
      .from("property_agent_assignments")
      .select("id, property_id, scope, status, starts_at, expires_at, approved_at, revoked_at, created_at, properties(id, name, property_type, status)", { count: "exact" })
      .eq("agent_user_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, from + perPage - 1);
    if (parsed.data.status) query = query.eq("status", parsed.data.status);
    const { data, count, error } = await query;
    // M-S8: a DB error on the assignments list must NOT be reported as empty.
    if (error) {
      console.error("[agent/assignments] query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(
      (data ?? []).map((a) => ({
        assignment_id: a.id,
        property_id: a.property_id,
        property_name: a.properties?.name ?? null,
        property_type: a.properties?.property_type ?? null,
        property_status: a.properties?.status ?? null,
        scope: a.scope,
        status: a.status,
        starts_at: a.starts_at,
        expires_at: a.expires_at,
        approved_at: a.approved_at,
        revoked_at: a.revoked_at,
        created_at: a.created_at,
      })),
      { pagination: { page: page, perPage: perPage, total: count ?? 0 } },
    );
  });
}
