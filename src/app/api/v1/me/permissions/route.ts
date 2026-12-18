import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** GET /api/v1/me/permissions — current active roles + effective permission codes.
 *
 *  Phase 1 fix: previously required `requireAccountActive()`, which returned
 *  403 for pending-verification users. This was inconsistent with
 *  `/api/v1/me` (which uses `requireAuth()` only) and blocked the dashboard
 *  shell from loading for newly registered users who had not yet verified
 *  their email. Now uses `requireAuth()` so the dashboard can render safely
 *  for pending users — mutations are still gated at each mutating endpoint
 *  via `requireAccountActive()` / `requirePermission()`. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const rateLimit = await enforceRateLimit(`${profileId}:me:permissions:read`, "read");
    if (rateLimit) return rateLimit;
    const supabase = await createClient();
    // RLS: a user may read their own user_roles; catalogue tables are public-read.
    const { data: roles, error: rolesError } = await supabase
      .from("user_roles")
      .select("role_id, status, assigned_at, expires_at")
      .eq("user_id", profileId)
      .eq("status", "active");
    if (rolesError) return fail("internal_error", "Could not load current roles");
    const roleIds = (roles ?? []).map((r) => r.role_id);
    if (roleIds.length === 0) {
      return ok({ roles: [], permissions: [] });
    }
    const [{ data: roleRows, error: roleRowsError }, { data: rolePerms, error: rolePermsError }] = await Promise.all([
      supabase.from("roles").select("id, name, display_name").in("id", roleIds),
      supabase.from("role_permissions").select("permission_id").in("role_id", roleIds),
    ]);
    if (roleRowsError || rolePermsError) return fail("internal_error", "Could not load role permissions");
    const permIds = Array.from(
      new Set((rolePerms ?? []).map((rp) => rp.permission_id)),
    );
    const { data: permRows, error: permissionsError } = await supabase
      .from("permissions")
      .select("id, code")
      .in("id", permIds.length ? permIds : ["00000000-0000-0000-0000-000000000000"]);
    if (permissionsError) return fail("internal_error", "Could not load permission catalogue");
    return ok({
      roles: (roleRows ?? []).map((r) => ({
        name: r.name,
        display_name: r.display_name,
      })),
      permissions: (permRows ?? []).map((p) => p.code),
    });
  });
}
