import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/users/[id] — user detail (admin only). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid user id");
    const { profileId } = await requirePermission("admin.users.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:user:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, email, first_name, last_name, phone, avatar_url, account_status, email_verified_at, phone_verified_at, created_at")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!profile) return fail("not_found", "User not found");
    const { data: roles } = await supabase
      .from("user_roles")
      .select("status, assigned_at, expires_at, revoked_at, roles(name, display_name)")
      .eq("user_id", parsed.data);
    return ok({
      ...profile,
      roles: (roles ?? []).map((r) => ({
        name: r.roles?.name, display_name: r.roles?.display_name,
        status: r.status, assigned_at: r.assigned_at, expires_at: r.expires_at, revoked_at: r.revoked_at,
      })),
    });
  });
}
