/**
 * GET /api/v1/admin/permissions — permission catalogue.
 * ===========================================================================
 * Phase 5.6 §4.F. Returns the permission catalogue.
 *   - code, description, category
 *
 * Authorization: admin.users.read_all.
 * Does NOT expose internal implementation details (e.g. permission id, created_at).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.users.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:perms:list`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase
      .from("permissions")
      .select("code, description, category")
      .order("category")
      .order("code");

    // M-S6: a DB error must NOT be reported as an empty permission catalogue.
    if (error) {
      console.error("[admin/permissions] catalogue query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }

    return ok(data ?? []);
  });
}
