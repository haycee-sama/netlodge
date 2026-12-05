import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient, serviceClientUntyped } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const statusSchema = z.object({
  account_status: z.enum(["active", "suspended", "deactivated", "banned"]),
  reason: z.string().min(1).max(500),
}).strict();

/**
 * API-1C Batch 3 — privilege-escalation backstop for admin user-status changes.
 *
 * The established NetLodge authorization model has exactly one elevated tier:
 * `root_admin`, the break-glass role. Migration 0028/0029 already protect
 * root_admin from being assigned or revoked by anyone who is not themselves a
 * root_admin (admin.roles.assign_root / admin.roles.revoke_root). The same
 * boundary must hold for account-status changes: a non-root_admin who holds
 * admin.users.manage (e.g. a super_admin) must NOT be able to suspend, ban,
 * deactivate or reinstate a root_admin account — that would let them lock out
 * the break-glass admin and effectively revoke root_admin through the back door.
 *
 * This helper enforces that single boundary using the existing has_role() and
 * has_permission() SECURITY DEFINER RPCs (migration 0012). It introduces NO new
 * permission code, NO numeric rank system, and NO change to the role taxonomy.
 * Legitimate workflows are preserved:
 *   - any admin (with admin.users.manage) acting on a non-root_admin target  → allowed
 *   - a root_admin acting on a root_admin target                            → allowed
 *   - a root_admin acting on a non-root_admin target                        → allowed
 *   - a non-root_admin acting on a root_admin target                        → denied (403)
 *
 * The actor identity is always taken from the authenticated session
 * (requirePermission already resolved `profileId` from self_profile_id()); the
 * target's root_admin status is read from trusted server-side data (the
 * user_roles join inside has_role). Client-supplied role/rank/user ids are
 * never trusted as proof of authorization.
 *
 * RLS remains the final boundary (profiles_update_admin requires
 * admin.users.manage); this is a defense-in-depth application-level backstop.
 */
async function assertCanManageTargetUser(actorProfileId: string, targetUserId: string): Promise<boolean> {
  // Resolve both actor and target root_admin status from trusted DB state.
  // has_role() is a SECURITY DEFINER RPC (migration 0012) granted to
  // authenticated and service_role; it reads user_roles directly, ignoring any
  // client-supplied identity claim.
  const svc = serviceClient();
  const { data: targetIsRoot } = await svc.rpc("has_role", { p_user: targetUserId, p_role: "root_admin" });
  if (!targetIsRoot) return true; // non-root target — admin.users.manage is sufficient
  // Target is root_admin. Only a root_admin actor may change their status.
  const { data: actorIsRoot } = await svc.rpc("has_role", { p_user: actorProfileId, p_role: "root_admin" });
  return Boolean(actorIsRoot);
}

/** PATCH /api/v1/admin/users/[id]/status — change user account status. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async (logger) => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid user id");
    const { profileId } = await requirePermission("admin.users.manage");
    const rl = await enforceRateLimit(`${profileId}:admin:user:status`, "mutation"); if (rl) return rl;
    // Prevent self-suspension
    if (parsed.data === profileId) return fail("invalid_request", "Cannot change your own account status");
    // API-1C Batch 3: privilege-escalation backstop. A non-root_admin must not
    // change the status of a root_admin target (mirrors assign_role/revoke_role
    // root_admin protection in migrations 0028/0029). Returns the established
    // authorization error (403) on denial.
    const allowed = await assertCanManageTargetUser(profileId, parsed.data);
    if (!allowed) return fail("unauthorized", "Cannot change the status of a root administrator");
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = statusSchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Validation failed", { details: parsedBody.error.issues });

    // T3 / FZ-6 (migration 0130): call the set_user_account_status SECURITY
    // DEFINER RPC instead of direct service_role writes on profiles +
    // user_status_history. The RPC re-checks admin.users.manage + the
    // root_admin backstop, records history, updates the status, and writes
    // the audit row in the same transaction. This makes the RPC the sole
    // writer (RLS is the authoritative boundary) and removes the partial-
    // state risk where history could be recorded but the status update fail.
    // Uses the untyped client because set_user_account_status is a new RPC
    // not yet in database.types.ts (FZ-10; T6 will regenerate the types).
    const svc: any = serviceClientUntyped();
    const { error: rpcErr } = await svc.rpc("set_user_account_status", {
      p_target_user_id: parsed.data,
      p_new_status: parsedBody.data.account_status,
      p_reason: parsedBody.data.reason,
      p_user_agent: null,
      p_correlation_id: null,
    });

    if (rpcErr) {
      const m = rpcErr.message || "";
      // Log the unexpected RPC error server-side (the client gets a stable
      // message; the raw RPC message is never leaked to the response).
      logger.error("[admin/users/[id]/status] set_user_account_status RPC failed", { err: rpcErr, target: parsed.data, profileId });
      if (/not found/i.test(m)) return fail("not_found", "User not found");
      if (/Cannot change the status of a root administrator/i.test(m)) return fail("unauthorized", "Cannot change the status of a root administrator");
      if (/missing permission/i.test(m)) return fail("missing_permission", "Missing permission to change user status");
      if (/Invalid account status/i.test(m)) return fail("validation_failed", m);
      return fail("internal_error", "Status update failed");
    }

    return ok({ updated: true, account_status: parsedBody.data.account_status });
  });
}
