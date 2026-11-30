/**
 * GET /api/v1/admin/roles — role catalogue.
 * ===========================================================================
 * Phase 5.6 §4.A. Returns the role catalogue with permission count and active
 * assignment count for each role. Authorization: admin.users.read_all.
 *
 * Catalogue fields exposed:
 *   id, name, display_name, description, is_administrative,
 *   is_assignable_via_api, permission_count, active_user_count
 *
 * Internal secrets / system metadata are NOT exposed.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.users.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:roles:list`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();

    // Roles are publicly readable (anon/authenticated SELECT policy).
    // We do not include internal columns like created_at.
    const { data: roles, error } = await supabase
      .from("roles")
      .select(
        "id, name, display_name, description, is_administrative, is_assignable_via_api",
      )
      .order("name");

    // M-S6: a DB error on the role catalogue must NOT be reported as an empty
    // list (admin would see a falsely empty role table).
    if (error) {
      console.error("[admin/roles] catalogue query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }

    // Fetch permission counts per role. These counts are part of the contract
    // (each role row carries permission_count); a failure would silently
    // report 0 permissions per role, so surface it.
    const { data: rpCounts, error: rpErr } = await supabase
      .from("role_permissions")
      .select("role_id");
    if (rpErr) {
      console.error("[admin/roles] permission-count query failed", { code: rpErr.code, message: rpErr.message, profileId });
      return fail("internal_error", "Lookup failed");
    }

    const permCountMap = new Map<string, number>();
    for (const row of rpCounts ?? []) {
      const rid = row.role_id as string;
      permCountMap.set(rid, (permCountMap.get(rid) ?? 0) + 1);
    }

    // Active assignment counts per role. RLS:
    //   user_roles_select_own_or_admin — visible when reader has
    //   admin.users.read_all (which we just required).
    const { data: urCounts, error: urErr } = await supabase
      .from("user_roles")
      .select("role_id")
      .eq("status", "active");
    if (urErr) {
      console.error("[admin/roles] active-user-count query failed", { code: urErr.code, message: urErr.message, profileId });
      return fail("internal_error", "Lookup failed");
    }

    const activeCountMap = new Map<string, number>();
    for (const row of urCounts ?? []) {
      const rid = row.role_id as string;
      activeCountMap.set(rid, (activeCountMap.get(rid) ?? 0) + 1);
    }

    const out = (roles ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      display_name: r.display_name,
      description: r.description,
      is_administrative: r.is_administrative,
      is_assignable_via_api: r.is_assignable_via_api,
      permission_count: permCountMap.get(r.id) ?? 0,
      active_user_count: activeCountMap.get(r.id) ?? 0,
    }));

    return ok(out);
  });
}
