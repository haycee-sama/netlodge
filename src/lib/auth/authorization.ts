/**
 * NetLodge — Centralized Server-Side Authorization
 * ===========================================================================
 * Reusable authorization operations for Next.js Server Components, Route
 * Handlers, and Server Actions. The database (RLS + SECURITY DEFINER helpers)
 * is the authoritative security boundary; this module is a thin, typed wrapper
 * that resolves the authenticated user and delegates permission/ownership/
 * assignment checks to the SQL helper functions (migration 0012).
 *
 * The Supabase server client (src/lib/supabase/server.ts) carries the user's
 * JWT, so auth.uid() resolves correctly inside the RPCs and RLS policies.
 *
 * Error conventions:
 *   401 — unauthenticated
 *   403 — authenticated but unauthorized / account not active
 *   404 — resource not found or intentionally concealed
 *   400 — invalid request
 *   500 — unexpected server failure
 *
 * Never trust a user_id supplied in a request body. Identity is derived from
 * the authenticated session via getUser().
 */
import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { User } from "@supabase/supabase-js";
import type { AgentDelegatedPermission } from "@/lib/types";

export type AuthErrorCode = 401 | 403 | 404 | 400 | 500;

export class AuthError extends Error {
  readonly status: AuthErrorCode;
  constructor(status: AuthErrorCode, message: string) {
    super(message);
    this.status = status;
    this.name = "AuthError";
  }
}

export interface AuthenticatedUser {
  user: User;
  profileId: string;
}

/**
 * Resolve the authenticated user + their profile id.
 * Throws AuthError(401) if not authenticated.
 */
export async function requireAuth(): Promise<AuthenticatedUser> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new AuthError(401, "Authentication required");
  }
  // self_profile_id() maps auth.uid() -> profiles.id (RLS lets a user read own profile)
  const { data: profileId, error } = await supabase.rpc("self_profile_id");
  if (error || !profileId) {
    // Identity exists in Auth but no profile row — provisioning may have failed.
    throw new AuthError(401, "Account not provisioned");
  }
  return { user, profileId };
}

/**
 * Resolve the authenticated user + profile, or return null (no throw).
 * Useful for public endpoints that optionally personalize.
 */
export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  try {
    return await requireAuth();
  } catch (e) {
    if (e instanceof AuthError && e.status === 401) return null;
    throw e;
  }
}

/**
 * Require the account to be active (not suspended/deactivated/banned).
 * Throws AuthError(403) if the account is not active.
 */
export async function requireAccountActive(): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAuth();
  const supabase = await createClient();
  const { data: active } = await supabase.rpc("is_account_active", {
    p_user: profileId,
  });
  if (!active) {
    throw new AuthError(403, "Account is not active");
  }
  return { user, profileId };
}

/**
 * Require that the current user holds a specific permission.
 * Delegates to the SQL has_permission() helper, which checks account status,
 * explicit deny/grant, and role-granted permissions.
 * Throws AuthError(403) if the permission is not held.
 */
export async function requirePermission(
  permissionCode: string,
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  const { data: allowed } = await supabase.rpc("has_permission", {
    p_user: profileId,
    p_permission: permissionCode,
  });
  if (!allowed) {
    throw new AuthError(403, `Missing permission: ${permissionCode}`);
  }
  return { user, profileId };
}

/**
 * Require that the current user holds ANY ONE of the listed permissions.
 * Used when multiple permissions can authorize the same coarse operation
 * (e.g. admin.roles.assign OR admin.roles.assign_root for the assign-role
 * route). The fine-grained per-target check is enforced inside the
 * SECURITY DEFINER RPC.
 *
 * Throws AuthError(403) if NONE of the permissions are held.
 */
export async function requirePermissionAnyOf(
  ...permissionCodes: string[]
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  if (permissionCodes.length === 0) {
    throw new AuthError(403, "No permission codes provided");
  }
  const supabase = await createClient();
  for (const code of permissionCodes) {
    const { data: allowed } = await supabase.rpc("has_permission", {
      p_user: profileId,
      p_permission: code,
    });
    if (allowed) {
      return { user, profileId };
    }
  }
  throw new AuthError(403, `Missing permission: any of ${permissionCodes.join(", ")}`);
}

/**
 * Check (without throwing) whether the user holds a permission.
 */
export async function checkPermission(
  permissionCode: string,
): Promise<boolean> {
  try {
    const { profileId } = await requireAccountActive();
    const supabase = await createClient();
    const { data: allowed } = await supabase.rpc("has_permission", {
      p_user: profileId,
      p_permission: permissionCode,
    });
    return Boolean(allowed);
  } catch {
    return false;
  }
}

/**
 * Require that the current user owns the given property.
 * Throws AuthError(404) if the property does not exist (concealed), or
 * AuthError(403) if it exists but the user does not own it.
 */
export async function requirePropertyOwnership(
  propertyId: string,
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  const { data: owns } = await supabase.rpc("owns_property", {
    p_user: profileId,
    p_property_id: propertyId,
  });
  if (!owns) {
    // Distinguish "not found" from "not yours" — but never leak existence.
    // A caller without ownership/assignment gets 404 for concealment.
    throw new AuthError(404, "Resource not available");
  }
  return { user, profileId };
}

/**
 * Require that the current user can manage the property (owns it OR has an
 * active agent assignment). Delegates to can_manage_property().
 */
export async function requirePropertyManagement(
  propertyId: string,
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  const { data: canManage } = await supabase.rpc("can_manage_property", {
    p_user: profileId,
    p_property_id: propertyId,
  });
  if (!canManage) {
    throw new AuthError(404, "Resource not available");
  }
  return { user, profileId };
}

/**
 * Require an active, approved, in-date assignment to this exact property.
 * Assignment scope labels are retained for historical compatibility only;
 * mutation authority is checked with requireAgentAssignmentPermission().
 */
export async function requireActiveAssignment(
  propertyId: string,
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  const { data: hasAssignment, error } = await supabase.rpc("has_active_assignment", {
    p_user: profileId,
    p_property_id: propertyId,
  });
  if (error) {
    throw new AuthError(500, "Could not verify property assignment");
  }
  if (!hasAssignment) {
    throw new AuthError(403, "No active assignment for this property");
  }
  return { user, profileId };
}

/**
 * Require an explicitly delegated operational capability for the current
 * Agent on one exact property. The database helper rechecks account status,
 * Agent role, assignment status/date window and the assignment permission.
 */
export async function requireAgentAssignmentPermission(
  propertyId: string,
  permissionCode: AgentDelegatedPermission,
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  const { data: allowed, error } = await supabase.rpc("has_agent_assignment_permission", {
    p_user: profileId,
    p_property_id: propertyId,
    p_permission_code: permissionCode,
  });
  if (error) {
    throw new AuthError(500, "Could not verify delegated property permission");
  }
  if (!allowed) {
    throw new AuthError(403, "Required property permission has not been delegated");
  }
  return { user, profileId };
}

/**
 * Require that the user holds a specific role (e.g. 'verification_officer').
 */
export async function requireRole(
  roleName: string,
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  const { data: has } = await supabase.rpc("has_role", {
    p_user: profileId,
    p_role: roleName,
  });
  if (!has) {
    throw new AuthError(403, `Missing role: ${roleName}`);
  }
  return { user, profileId };
}

/**
 * Require that the current user has verified MFA enrolled.
 * Calls the has_verified_mfa SQL helper (migration 0072) which checks
 * auth.mfa_factors for verified factors.
 *
 * Used as a defense-in-depth gate for root_admin operations. The DB-level
 * enforcement (assign_role RPC refuses to assign root_admin without MFA)
 * prevents the bad state from existing; this server-side check ensures
 * the user STILL has MFA at use time (not removed after assignment).
 *
 * For full AAL2 (current-session-used-MFA) enforcement, the caller should
 * additionally check the JWT's `aal` claim — this helper verifies
 * enrollment, not the current session's assurance level.
 */
export async function requireMfa(): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  const { data: hasMfa } = await supabase.rpc("has_verified_mfa", {
    p_user: profileId,
  });
  if (!hasMfa) {
    throw new AuthError(403, "MFA verification required for this action");
  }
  return { user, profileId };
}

/**
 * Require MFA only if the target role is root_admin.
 * Used in role assign/revoke routes: the RPC enforces MFA at the DB layer,
 * but this server-side check provides early-fail before the RPC call and
 * defense-in-depth in case the RPC is bypassed.
 */
export async function requireMfaForRootAdminTarget(
  targetRoleName: string,
): Promise<AuthenticatedUser | null> {
  if (targetRoleName === "root_admin") {
    return requireMfa();
  }
  // Non-root target — no MFA requirement. Return the authenticated user
  // without the MFA check so callers can chain.
  return requireAccountActive();
}

/**
 * Convert an AuthError into a Next.js Response with the correct status.
 * Never leak private resource existence through error messages.
 */
export function authErrorResponse(err: unknown): Response {
  if (err instanceof AuthError) {
    const body = { error: err.message };
    // For 404, keep the message generic to avoid leaking existence.
    const message =
      err.status === 404 ? "Resource not available" : err.message;
    return new Response(JSON.stringify({ error: message }), {
      status: err.status,
      headers: { "content-type": "application/json" },
    });
  }
  return new Response(JSON.stringify({ error: "Internal server error" }), {
    status: 500,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Authorize a storage upload for a SPECIFIC property (resolves the storage
 * path-binding gap from Phase 4.3). Validates that the current user can manage
 * the EXACT property whose id appears in the object path — not just "some"
 * property. Call this server-side before generating a Supabase Storage upload
 * URL.
 *
 * @param propertyId - the property id extracted from the intended object path.
 * @param bucket - the storage bucket name (property-images | room-photos |
 *                 property-documents | verification-evidence).
 * @throws AuthError(403) if the user cannot manage the specific property.
 * @throws AuthError(404) if the property does not exist (concealed).
 */
export async function requireStorageUploadAuthorization(
  propertyId: string,
  bucket: "property-images" | "room-photos" | "property-documents" | "verification-evidence",
): Promise<AuthenticatedUser> {
  const { user, profileId } = await requireAccountActive();
  const supabase = await createClient();
  // Property documents are ownership-only. Verification evidence uses its
  // dedicated applicant/officer flow and must never pass through this helper.
  const { data: owns, error: ownershipError } = await supabase.rpc("owns_property", {
    p_user: profileId,
    p_property_id: propertyId,
  });
  if (ownershipError) throw new AuthError(500, "Could not verify property ownership");

  if (bucket === "verification-evidence") {
    throw new AuthError(403, "Use the dedicated verification evidence upload flow");
  }

  if (bucket === "property-documents") {
    if (!owns) throw new AuthError(404, "Resource not available");
    return { user, profileId };
  }

  if (!owns) {
    const { data: delegated, error: delegationError } = await supabase.rpc(
      "has_agent_assignment_permission",
      {
        p_user: profileId,
        p_property_id: propertyId,
        p_permission_code: "agent.properties.media.manage_assigned",
      },
    );
    if (delegationError) throw new AuthError(500, "Could not verify delegated media permission");
    if (!delegated) throw new AuthError(404, "Resource not available");
  }

  return { user, profileId };
}

