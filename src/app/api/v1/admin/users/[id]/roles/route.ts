/**
 * GET /api/v1/admin/users/[id]/roles — target user's role assignments.
 * POST /api/v1/admin/users/[id]/roles — assign a role.
 * ===========================================================================
 * Phase 5.6 §4.C & §4.D.
 *
 * GET returns the target user's active AND historical (revoked) assignments.
 * The target user id is validated and resolved through the profiles table
 * (auth_user_id mapping). Authorization: admin.users.read_all.
 *
 * POST body: { role_id, reason }
 *   - actor is derived from the authenticated session (never from body)
 *   - role_id is resolved to role name and forwarded to assign_role RPC
 * Authorization: admin.roles.assign (verified by the RPC as well).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, requirePermissionAnyOf, requireMfaForRootAdminTarget } from "@/lib/auth/authorization";
import { getRequestContext } from "@/lib/api/request-context";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { roleAssignSchema as assignSchema } from "@/lib/api/route-schemas";

export const dynamic = "force-dynamic";

// The role-assign schema is imported from the single source of truth in
// `@/lib/api/route-schemas`, shared with the OpenAPI registry. This guarantees
// the documented contract and the runtime validation cannot drift apart.
// Re-exported under a stable name so the identity regression test in
// `routes.test.ts` can assert the route uses the exact object reference the
// OpenAPI registry receives.
export { assignSchema as _openapi_roleAssignSchema };

/** GET /api/v1/admin/users/[id]/roles */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid user id");

    // requirePermission is used (not requirePermissionAnyOf) because reading
    // another user's role assignments is gated by the singular admin.users.read_all
    // permission. root_admin does NOT hold admin.users.read_all (root_admin is
    // a break-glass role, not a general admin-reader).
    const { profileId } = await requirePermission("admin.users.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:user:roles:get`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();

    // Validate target user exists (conceal existence with 404).
    const { data: profile } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", parsed.data)
      .maybeSingle();
    if (!profile) return fail("not_found", "Resource not available");

    // Fetch all assignments (active + revoked). RLS:
    //   user_roles_select_own_or_admin — visible when reader has
    //   admin.users.read_all.
    //
    // We do NOT expose assigner/revoker email or other personal info — only
    // their profile id (the admin audit trail identifies them by id).
    const { data: assignments, error } = await supabase
      .from("user_roles")
      .select(
        "id, role_id, status, assigned_at, assigned_by, revoked_at, revoked_by, expires_at, created_at, updated_at, roles!inner(name, display_name)",
      )
      .eq("user_id", parsed.data)
      .order("assigned_at", { ascending: false });

    if (error) return fail("internal_error", "Lookup failed");

    const out = (assignments ?? []).map((a: {
      id: string;
      role_id: string;
      status: string;
      assigned_at: string;
      assigned_by: string | null;
      revoked_at: string | null;
      revoked_by: string | null;
      expires_at: string | null;
      created_at: string;
      updated_at: string;
      roles: { name: string; display_name: string };
    }) => ({
      id: a.id,
      role_id: a.role_id,
      role_name: a.roles.name,
      role_display_name: a.roles.display_name,
      status: a.status,
      assigned_at: a.assigned_at,
      assigned_by: a.assigned_by,
      revoked_at: a.revoked_at,
      revoked_by: a.revoked_by,
      expires_at: a.expires_at,
    }));

    return ok({
      user_id: parsed.data,
      assignments: out,
      total: out.length,
    });
  });
}

/** POST /api/v1/admin/users/[id]/roles — assign a role. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedTarget = uuidSchema.safeParse(id);
    if (!parsedTarget.success) return fail("invalid_uuid", "Invalid user id");

    // Authorization: coarse check — actor must hold EITHER admin.roles.assign
    // (for ordinary roles) OR admin.roles.assign_root (for root_admin). The
    // fine-grained per-target check is enforced inside the assign_role RPC.
    const { profileId } = await requirePermissionAnyOf("admin.roles.assign", "admin.roles.assign_root");
    const rl = await enforceRateLimit(`${profileId}:admin:user:roles:assign`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = assignSchema.safeParse(body);
    if (!parsedBody.success) {
      return fail("validation_failed", "Validation failed", {
        details: parsedBody.error.issues,
      });
    }

    const supabase = await createTypedClient();

    // Resolve role_id -> role name (the RPC takes the name).
    const { data: role } = await supabase
      .from("roles")
      .select("id, name")
      .eq("id", parsedBody.data.role_id)
      .maybeSingle();
    if (!role) return fail("not_found", "Role not found");

    // Phase 2: MFA enforcement for root_admin targets.
    // The assign_role RPC also checks this at the DB layer, but this
    // server-side check provides early-fail + defense-in-depth.
    try {
      await requireMfaForRootAdminTarget(role.name);
    } catch (e: any) {
      if (e?.status === 403) {
        return fail("unauthorized", e.message || "MFA verification required to assign root_admin");
      }
      throw e;
    }

    const ctx = getRequestContext(request);
    // Call the atomic SECURITY DEFINER RPC. Actor is derived inside the
    // function from the authenticated session — we never pass an actor.
    const { data, error } = await supabase.rpc("assign_role", {
      p_target_user: parsedTarget.data,
      p_role_name: role.name,
      p_reason: parsedBody.data.reason,
      p_user_agent: ctx.user_agent,
      p_correlation_id: ctx.correlation_id,
    });

    if (error) {
      // Map known safeguard failures to structured responses.
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/cannot assign a role to yourself/i.test(msg)) return fail("unauthorized", "Self-assignment is forbidden");
      if (/duplicate active assignment/i.test(msg)) return fail("conflict", "Active assignment already exists");
      if (/target user not found/i.test(msg)) return fail("not_found", "Target user not found");
      if (/target account not active/i.test(msg)) return fail("conflict", "Target account not active");
      // L-7 (Batch 4): forward a stable message, not the raw RPC `msg`.
      if (/missing permission/i.test(msg)) return fail("missing_permission", "Missing permission for this role assignment");
      if (/not assignable via the api/i.test(msg)) return fail("unauthorized", "Role is not API-assignable");
      if (/role not found/i.test(msg)) return fail("not_found", "Role not found");
      if (/reason is required/i.test(msg)) return fail("validation_failed", "Reason is required");
      if (/must have verified mfa/i.test(msg)) return fail("unauthorized", "Target user must have verified MFA before root_admin can be assigned");
      // Unique-violation from concurrent attempts (defensive — RPC pre-checks).
      // Supabase JS surfaces this as error.code === "23505" OR via message text.
      if (error.code === "23505" || /duplicate key|unique constraint/i.test(msg)) {
        return fail("conflict", "Active assignment already exists");
      }
      return fail("internal_error", "Assignment failed");
    }

    return ok({ assignment_id: data, assigned: true });
  });
}
