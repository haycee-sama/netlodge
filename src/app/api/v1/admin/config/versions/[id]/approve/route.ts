/** POST /api/v1/admin/config/versions/[id]/approve — approve pending version. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid version id");
    const { profileId } = await requirePermission("admin.platform.settings.manage");
    const rl = await enforceRateLimit(`${profileId}:admin:config:approve`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("approve_config_version", { p_version_id: parsed.data });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized");
      if (/cannot approve your own/i.test(m)) return fail("conflict", "Cannot approve your own change — maker-checker required");
      if (/can only approve pending/i.test(m)) return fail("conflict", "Can only approve pending versions");
      if (/config version not found/i.test(m)) return fail("not_found", "Version not found");
      return fail("internal_error", "Could not approve");
    }
    return ok({ approved: true });
  });
}
