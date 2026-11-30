import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  action: z.string().max(100).optional(),
}).strict();

/** GET /api/v1/admin/audit-logs — audit log access (admin.audit.read). */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.audit.read");
    const rl = await enforceRateLimit(`${profileId}:admin:audit:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    // M-S7: an invalid query must be rejected (400), not silently reported as
    // an empty success.
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    let query = supabase
      .from("audit_logs")
      .select("id, actor_user_id, action, resource_type, resource_id, severity, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + parsed.data.per_page - 1);
    if (parsed.data.action) query = query.eq("action", parsed.data.action);
    const { data, count, error } = await query;
    // M-S3-class: a DB error on the audit log must NOT be reported as empty.
    if (error) {
      console.error("[admin/audit-logs] query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } });
  });
}
