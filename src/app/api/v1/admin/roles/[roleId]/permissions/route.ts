/**
 * GET /api/v1/admin/roles/[roleId]/permissions — role permission detail.
 * ===========================================================================
 * Phase 5.6 §4.G. Returns the permissions currently mapped to the role.
 * Read-only — no mutation capability is exposed (per §4.G: "do not implement
 * permission-mapping mutation unless the existing authorization architecture
 * provides a safe, independently authorized mechanism").
 *
 * Authorization: admin.users.read_all (explicit role-permission read permission).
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
    const rl = await enforceRateLimit(`${profileId}:admin:role:perms`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();

    // Confirm role exists (don't leak — 404 either way).
    const { data: role } = await supabase
      .from("roles")
      .select("id, name")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!role) return fail("not_found", "Resource not available");

    const { data: mappings, error } = await supabase
      .from("role_permissions")
      .select("permissions!inner(code, description, category)")
      .eq("role_id", parsed.data);

    if (error) return fail("internal_error", "Lookup failed");

    const permissions = (mappings ?? []).map((m: { permissions: { code: string; description: string | null; category: string } }) => ({
      code: m.permissions.code,
      description: m.permissions.description,
      category: m.permissions.category,
    }));

    return ok({
      role_id: role.id,
      role_name: role.name,
      permissions,
      count: permissions.length,
    });
  });
}
