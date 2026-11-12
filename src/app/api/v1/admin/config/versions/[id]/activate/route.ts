/** POST /api/v1/admin/config/versions/[id]/activate — activate an approved scheduled version. */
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
    const rl = await enforceRateLimit(`${profileId}:admin:config:activate`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("activate_scheduled_config", { p_version_id: parsed.data });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized");
      if (/can only activate approved/i.test(m)) return fail("conflict", "Can only activate approved versions");
      if (/effective date has not arrived/i.test(m)) return fail("conflict", "Effective date has not arrived yet");
      if (/config version not found/i.test(m)) return fail("not_found", "Version not found");
      return fail("internal_error", "Could not activate");
    }
    return ok({ activated: true });
  });
}
