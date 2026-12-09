import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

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
    // Use service-role for the update (RLS profiles_update_admin requires admin.users.manage)
    const svc = serviceClient();
    // Record status history
    const { data: current, error: currentError } = await svc.from("profiles").select("account_status").eq("id", parsed.data).maybeSingle();
    if (currentError) return fail("internal_error", "Could not load current account status");
    if (!current) return fail("not_found", "User not found");
    if (current.account_status === parsedBody.data.account_status) {
      return fail("conflict", "Account already has the requested status");
    }
    const { data: updated, error: updateError } = await svc
      .from("profiles")
      .update({ account_status: parsedBody.data.account_status })
      .eq("id", parsed.data)
      .eq("account_status", current.account_status)
      .select("id")
      .maybeSingle();
    if (updateError) return fail("internal_error", "Status update failed");
    if (!updated) return fail("conflict", "Account status changed concurrently; reload and retry");
    const { error: historyError } = await svc.from("user_status_history").insert({
      user_id: parsed.data,
      previous_status: current.account_status,
      new_status: parsedBody.data.account_status,
      changed_by: profileId,
      reason: parsedBody.data.reason,
    });
    if (historyError) return fail("internal_error", "Status changed but status history could not be recorded");
    // Audit
    const action = parsedBody.data.account_status === "active" ? "account.reinstated" :
                   parsedBody.data.account_status === "suspended" ? "account.suspended" :
                   parsedBody.data.account_status === "banned" ? "account.banned" : "account.deactivated";
    const { error: auditError } = await svc.rpc("log_audit_event", {
      p_action: action, p_resource_type: "user", p_resource_id: parsed.data,
      p_severity: "warning", p_actor_user_id: profileId,
    });
    if (auditError) return fail("internal_error", "Status changed but audit logging failed");
    return ok({ updated: true, account_status: parsedBody.data.account_status });
  });
}
