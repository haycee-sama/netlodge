/** POST /api/v1/admin/config/versions/[id]/reject — reject pending version. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const rejectSchema = z.object({ rejection_reason: z.string().min(10).max(2000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid version id");
    const { profileId } = await requirePermission("admin.platform.settings.manage");
    const rl = await enforceRateLimit(`${profileId}:admin:config:reject`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = rejectSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("reject_config_version", {
      p_version_id: parsed.data,
      p_rejection_reason: p.data.rejection_reason,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized");
      if (/rejection reason required/i.test(m)) return fail("validation_failed", "Rejection reason required");
      if (/too long/i.test(m)) return fail("validation_failed", "Reason too long");
      if (/can only reject pending/i.test(m)) return fail("conflict", "Can only reject pending versions");
      if (/config version not found/i.test(m)) return fail("not_found", "Version not found");
      return fail("internal_error", "Could not reject");
    }
    return ok({ rejected: true });
  });
}
