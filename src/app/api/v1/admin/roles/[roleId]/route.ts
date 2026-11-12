/**
 * GET /api/v1/admin/roles/[roleId] — role detail.
 * ===========================================================================
 * Phase 5.6 §4.B. Returns:
 *   - Role info (id, name, display_name, description, is_administrative,
 *     is_assignable_via_api)
 *   - Assigned permissions (code, description, category)
 *   - Active assignment count
 *   - Relevant restrictions (e.g. root_admin requires admin.roles.assign_root)
 *
 * Authorization: admin.users.read_all (explicit role-read permission).
 * Does NOT expose personal information about assigned users.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ roleId: string }> },
) {
  return withErrorHandling(async () => {
    const { roleId } = await params;
    const parsed = uuidSchema.safeParse(roleId);
    if (!parsed.success) return fail("invalid_uuid", "Invalid role id");

    const { profileId } = await requirePermission("admin.users.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:roles:detail`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();

    const { data: role, error } = await supabase
      .from("roles")
      .select(
        "id, name, display_name, description, is_administrative, is_assignable_via_api",
      )
      .eq("id", parsed.data)
      .maybeSingle();

    if (error || !role) return fail("not_found", "Resource not available");

    // Permissions mapped to this role.
    const { data: perms } = await supabase
      .from("role_permissions")
      .select(
        "permissions!inner(code, description, category)",
      )
      .eq("role_id", parsed.data);

    const permissions = (perms ?? []).map((p: { permissions: { code: string; description: string | null; category: string } }) => ({
      code: p.permissions.code,
      description: p.permissions.description,
      category: p.permissions.category,
    }));

    // Active assignment count.
    const { count } = await supabase
      .from("user_roles")
      .select("id", { count: "exact", head: true })
      .eq("role_id", parsed.data)
      .eq("status", "active");

    // Restrictions — derived from role name.
    const restrictions: string[] = [];
    if (role.name === "root_admin") {
      restrictions.push(
        "assign/revoke requires admin.roles.assign_root / admin.roles.revoke_root (held only by root_admin)",
        "last active holder cannot be removed (break-glass protection)",
      );
    }
    if (!role.is_assignable_via_api) {
      restrictions.push("not assignable via the API");
    }

    return ok({
      id: role.id,
      name: role.name,
      display_name: role.display_name,
      description: role.description,
      is_administrative: role.is_administrative,
      is_assignable_via_api: role.is_assignable_via_api,
      permissions,
      active_assignment_count: count ?? 0,
      restrictions,
    });
  });
}
