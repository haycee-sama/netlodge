import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import { getRequestContext } from "@/lib/api/request-context";

export const dynamic = "force-dynamic";

const statusSchema = z.object({
  account_status: z.enum(["active", "suspended", "deactivated", "banned"]),
  reason: z.string().min(1).max(500),
}).strict();

/** PATCH /api/v1/admin/users/[id]/status — change user account status. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid user id");
    const { profileId } = await requirePermission("admin.users.manage");
    const rl = await enforceRateLimit(`${profileId}:admin:user:status`, "mutation"); if (rl) return rl;
    // Prevent self-suspension
    if (parsed.data === profileId) return fail("invalid_request", "Cannot change your own account status");
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = statusSchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Validation failed", { details: parsedBody.error.issues });
    const supabase: any = await createTypedClient();
    const ctx = getRequestContext(request);
    const { error } = await supabase.rpc("admin_change_user_status", {
      p_user_id: parsed.data,
      p_new_status: parsedBody.data.account_status,
      p_reason: parsedBody.data.reason,
      p_user_agent: ctx.user_agent,
      p_correlation_id: ctx.correlation_id,
    });

    if (error) {
      if (error.code === "42501") return fail("unauthorized", "This account is not permitted to change the requested status.");
      if (error.code === "P0002") return fail("not_found", "User not found");
      if (error.code === "23505") return fail("conflict", "Account already has the requested status");
      if (error.code === "22023") return fail("validation_failed", "Invalid status change");
      return fail("internal_error", "Status update failed");
    }
    return ok({ updated: true, account_status: parsedBody.data.account_status });
  });
}
