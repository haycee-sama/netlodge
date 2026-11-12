/** GET /api/v1/admin/config/versions/[id] — config version detail + history. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid version id");
    const { profileId } = await requirePermission("admin.platform.settings.manage");
    const rl = await enforceRateLimit(`${profileId}:admin:config:detail`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data: version, error } = await supabase
      .from("platform_config_versions")
      .select("*")
      .eq("id", parsed.data)
      .maybeSingle();
    if (error || !version) return fail("not_found", "Config version not available");
    // Get definition
    const { data: definition } = await supabase
      .from("platform_config_definitions")
      .select("*")
      .eq("key", version.config_key)
      .maybeSingle();
    // Get version history for this config key
    const { data: history } = await supabase
      .from("platform_config_versions")
      .select("id, version_number, value, status, effective_from, effective_to, change_reason, created_by, approved_by, approved_at, rejected_by, rejected_at, rejection_reason, created_at")
      .eq("config_key", version.config_key)
      .order("version_number", { ascending: false });
    return ok({ version, definition, history: history ?? [] });
  });
}
