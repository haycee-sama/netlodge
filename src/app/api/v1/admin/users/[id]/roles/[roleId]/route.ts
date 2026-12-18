/**
 * DELETE /api/v1/admin/users/[id]/roles/[roleId] — revoke a role.
 * ===========================================================================
 * Phase 5.6 §4.E.
 *
 * Body (or ?reason= query): { reason: string }
 *   - reason is mandatory
 *
 * Authorization: admin.roles.revoke (verified by the RPC as well).
 *
 * Safeguards (enforced inside the revoke_role RPC, NOT just here):
 *   - actor derived from authenticated session
 *   - target assignment must exist and be active
 *   - self-revocation forbidden
 *   - last active root_admin cannot be removed (break-glass protection)
 *   - atomic UPDATE: row status -> 'revoked', revoked_at, revoked_by set
 *   - history preserved (row is NOT deleted)
 *   - trusted audit event written inside the same transaction
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf, requireMfaForRootAdminTarget } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const revokeSchema = z.object({
  reason: z.string().min(1).max(1000),
}).strict();

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; roleId: string }> },
) {
  return withErrorHandling(async () => {
    const { id, roleId } = await params;
    const parsedTarget = uuidSchema.safeParse(id);
    if (!parsedTarget.success) return fail("invalid_uuid", "Invalid user id");
    const parsedRole = uuidSchema.safeParse(roleId);
    if (!parsedRole.success) return fail("invalid_uuid", "Invalid role id");

    // Authorization: coarse check — actor must hold EITHER admin.roles.revoke
    // (for ordinary roles) OR admin.roles.revoke_root (for root_admin). The
    // fine-grained per-target check is enforced inside the revoke_role RPC.
    const { profileId } = await requirePermissionAnyOf("admin.roles.revoke", "admin.roles.revoke_root");
    const rl = await enforceRateLimit(`${profileId}:admin:user:roles:revoke`, "mutation");
    if (rl) return rl;

    // Body may be sent with DELETE — or reason may come from ?reason= query.
    let reason: string | null = null;
    const url = new URL(request.url);
    const queryReason = url.searchParams.get("reason");
    if (queryReason) reason = queryReason;
    else {
      const body = await request.json().catch(() => null);
      if (body) {
        const parsedBody = revokeSchema.safeParse(body);
        if (!parsedBody.success) {
          return fail("validation_failed", "Reason is required", {
            details: parsedBody.error.issues,
          });
        }
        reason = parsedBody.data.reason;
      }
    }
    if (!reason) return fail("validation_failed", "Reason is required");

    const supabase = await createTypedClient();

    // Resolve role_id -> role name.
    const { data: role } = await supabase
      .from("roles")
      .select("id, name")
      .eq("id", parsedRole.data)
      .maybeSingle();
    if (!role) return fail("not_found", "Role not found");

    // Root-admin revocation is break-glass access. Require MFA on the acting
    // session before reaching the database RPC, regardless of which UI/API
    // initiated the change. The RPC still enforces role and last-root rules.
    try {
      await requireMfaForRootAdminTarget(role.name);
    } catch (e: any) {
      if (e?.status === 403) return fail("unauthorized", e.message || "MFA verification required to revoke root_admin");
      throw e;
    }

    // Call the atomic SECURITY DEFINER RPC.
    const { data, error } = await supabase.rpc("revoke_role", {
      p_target_user: parsedTarget.data,
      p_role_name: role.name,
      p_reason: reason,
    });

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/cannot revoke your own role/i.test(msg)) return fail("unauthorized", "Self-revocation is forbidden");
      if (/no active assignment/i.test(msg)) return fail("not_found", "No active assignment to revoke");
      if (/last active root_admin/i.test(msg)) return fail("conflict", "Cannot remove the last active root_admin");
      if (/target user not found/i.test(msg)) return fail("not_found", "Target user not found");
      if (/missing permission/i.test(msg)) return fail("missing_permission", msg);
      if (/role not found/i.test(msg)) return fail("not_found", "Role not found");
      if (/reason is required/i.test(msg)) return fail("validation_failed", "Reason is required");
      return fail("internal_error", "Revocation failed");
    }

    return ok({ assignment_id: data, revoked: true });
  });
}
