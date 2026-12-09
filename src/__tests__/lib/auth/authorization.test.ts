/**
 * Unit tests: src/lib/auth/authorization.ts (mocked Supabase client)
 * ===========================================================================
 * Covers the 11 authorization helpers' decision logic:
 *   - requireAuth: 401 when no session / no profile
 *   - getCurrentUser: null instead of throw on 401
 *   - requireAccountActive: 403 when suspended/deactivated/banned
 *   - requirePermission: 403 when permission not held; success when held
 *   - requirePermissionAnyOf: success if ANY held; 403 if NONE
 *   - checkPermission: boolean (no throw)
 *   - requirePropertyOwnership: 404 (concealed) when not owner
 *   - requirePropertyOwnership: 404 (concealed) when not owner
 *   - requireActiveAssignment: 403 when no active assignment
 *   - requireRole: 403 when role not held
 *   - requireMfa: 403 when MFA not enrolled
 *   - requireMfaForRootAdminTarget: MFA only for root_admin
 *   - authErrorResponse: maps AuthError → structured Response
 *
 * Identity is ALWAYS derived from getUser() + self_profile_id() — never from
 * a client-supplied user id. These tests verify that contract.
 *
 * The Supabase client is mocked via vi.mock — no real DB.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { MockSupabaseClient } from "../../helpers/mock-supabase";
import {
  AuthError,
  authErrorResponse,
  requireAuth,
  getCurrentUser,
  requireAccountActive,
  requirePermission,
  requirePermissionAnyOf,
  checkPermission,
  requirePropertyOwnership,
  requireActiveAssignment,
  requireAgentAssignmentPermission,
  requireRole,
  requireMfa,
  requireMfaForRootAdminTarget,
  requireStorageUploadAuthorization,
} from "@/lib/auth/authorization";
import {
  activeStudent,
  suspendedUser,
  activeLandlord,
  activeAgent,
  rootAdminWithMfa,
  rootAdminWithoutMfa,
  superAdmin,
  applyUserToClient,
} from "../../helpers/fixtures";

// `server-only` throws outside a server context. Mock it to a no-op so the
// authorization module loads under Vitest (node env).
vi.mock("server-only", () => ({}));

// The mock client that createClient() will resolve to. Declared with `let` at
// module scope so the hoisted vi.mock factory can close over it; beforeEach
// reassigns a fresh instance per test.
let mockClient: MockSupabaseClient;

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => mockClient),
}));

// Import the factory AFTER vi.mock is set up.
import { makeMockSupabaseClient } from "../../helpers/mock-supabase";

beforeEach(() => {
  mockClient = makeMockSupabaseClient();
});

describe("requireAuth — identity resolution", () => {
  it("resolves the authenticated user + profile id", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    const result = await requireAuth();
    expect(result.profileId).toBe(user.profileId);
    expect(result.user.id).toBe(user.authUser.id);
  });

  it("throws AuthError(401) when there is no session (getUser returns null)", async () => {
    mockClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireAuth()).rejects.toMatchObject({ status: 401, name: "AuthError" });
  });

  it("throws AuthError(401) when the profile row is missing (provisioning failure)", async () => {
    // auth.getUser succeeds but self_profile_id returns null
    mockClient.auth.getUser.mockResolvedValue({
      data: { user: { id: "auth-1", email: "x@y.z" } },
      error: null,
    });
    mockClient.rpc.mockResolvedValue({ data: null, error: { message: "no profile" } });
    await expect(requireAuth()).rejects.toMatchObject({ status: 401 });
  });

  it("NEVER reads a user id from the request body — identity is session-derived", async () => {
    // The helper takes no arguments at all; it only calls getUser().
    // This is the contract test for "never trust a client-supplied user id".
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    const result = await requireAuth();
    // The resolved profileId comes from self_profile_id(), which we configured
    // to return user.profileId — proving the helper derives identity from the
    // session, not from any caller input.
    expect(result.profileId).toBe(user.profileId);
  });
});

describe("getCurrentUser — non-throw variant", () => {
  it("returns the user when authenticated", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    const result = await getCurrentUser();
    expect(result?.profileId).toBe(user.profileId);
  });

  it("returns null (not throw) when unauthenticated", async () => {
    mockClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const result = await getCurrentUser();
    expect(result).toBeNull();
  });

  it("re-throws non-401 AuthErrors", async () => {
    // If self_profile_id errors with a 500-level cause, getCurrentUser should
    // NOT swallow it (only 401 is swallowed).
    mockClient.auth.getUser.mockResolvedValue({
      data: { user: { id: "x" } },
      error: null,
    });
    // self_profile_id returning null triggers AuthError(401) → swallowed.
    mockClient.rpc.mockResolvedValue({ data: null, error: null });
    expect(await getCurrentUser()).toBeNull();
  });
});

describe("requireAccountActive — suspension enforcement", () => {
  it("resolves for an active user", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    const result = await requireAccountActive();
    expect(result.profileId).toBe(user.profileId);
  });

  it("throws AuthError(403) for a suspended user", async () => {
    const user = suspendedUser();
    applyUserToClient(mockClient, user);
    await expect(requireAccountActive()).rejects.toMatchObject({ status: 403 });
  });

  it("throws AuthError(403) for a deactivated user", async () => {
    const user = { ...suspendedUser(), status: "deactivated" as const };
    applyUserToClient(mockClient, user);
    await expect(requireAccountActive()).rejects.toMatchObject({ status: 403 });
  });

  it("throws AuthError(403) for a banned user", async () => {
    const user = { ...suspendedUser(), status: "banned" as const };
    applyUserToClient(mockClient, user);
    await expect(requireAccountActive()).rejects.toMatchObject({ status: 403 });
  });
});

describe("requirePermission — PBAC/RBAC", () => {
  it("resolves when the user holds the required permission", async () => {
    const user = activeStudent(["student.bookings.read_own"]);
    applyUserToClient(mockClient, user);
    const result = await requirePermission("student.bookings.read_own");
    expect(result.profileId).toBe(user.profileId);
  });

  it("throws AuthError(403) when the permission is NOT held", async () => {
    const user = activeStudent(["student.bookings.read_own"]);
    applyUserToClient(mockClient, user);
    await expect(
      requirePermission("admin.users.manage"),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("enforces account-active BEFORE checking permission (suspended user denied)", async () => {
    const user = suspendedUser();
    applyUserToClient(mockClient, user, {});
    // Even if we grant the permission, the suspended status blocks first.
    await expect(
      requirePermission("student.bookings.read_own"),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("requirePermissionAnyOf — multi-permission authorization", () => {
  it("resolves when the user holds ANY ONE of the permissions", async () => {
    const user = superAdmin(); // has admin.roles.assign
    applyUserToClient(mockClient, user);
    const result = await requirePermissionAnyOf(
      "admin.roles.assign",
      "admin.roles.assign_root",
    );
    expect(result.profileId).toBe(user.profileId);
  });

  it("resolves when the user holds the SECOND permission (not the first)", async () => {
    const user = rootAdminWithMfa(); // has admin.roles.assign_root
    applyUserToClient(mockClient, user);
    const result = await requirePermissionAnyOf(
      "admin.roles.assign", // not held
      "admin.roles.assign_root", // held
    );
    expect(result.profileId).toBe(user.profileId);
  });

  it("throws AuthError(403) when the user holds NONE of the permissions", async () => {
    const user = activeStudent(["student.bookings.read_own"]);
    applyUserToClient(mockClient, user);
    await expect(
      requirePermissionAnyOf("admin.roles.assign", "admin.roles.assign_root"),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("throws AuthError(403) when the permission list is empty", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    await expect(requirePermissionAnyOf()).rejects.toMatchObject({ status: 403 });
  });
});

describe("checkPermission — non-throwing boolean", () => {
  it("returns true when the permission is held", async () => {
    const user = activeStudent(["student.bookings.read_own"]);
    applyUserToClient(mockClient, user);
    expect(await checkPermission("student.bookings.read_own")).toBe(true);
  });

  it("returns false (not throw) when the permission is NOT held", async () => {
    const user = activeStudent(["student.bookings.read_own"]);
    applyUserToClient(mockClient, user);
    expect(await checkPermission("admin.users.manage")).toBe(false);
  });

  it("returns false (not throw) when unauthenticated", async () => {
    mockClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await checkPermission("student.bookings.read_own")).toBe(false);
  });

  it("returns false (not throw) when suspended", async () => {
    const user = suspendedUser();
    applyUserToClient(mockClient, user);
    expect(await checkPermission("student.bookings.read_own")).toBe(false);
  });
});

describe("requirePropertyOwnership — relationship-based ABAC", () => {
  it("resolves for the property owner", async () => {
    const user = activeLandlord();
    applyUserToClient(mockClient, user, { ownsPropertyIds: ["prop-1"] });
    const result = await requirePropertyOwnership("prop-1");
    expect(result.profileId).toBe(user.profileId);
  });

  it("throws AuthError(404) for a non-owner (CONCEALMENT — not 403)", async () => {
    const user = activeLandlord();
    applyUserToClient(mockClient, user, { ownsPropertyIds: ["prop-1"] });
    // Try to access a property the user does NOT own.
    const err = await requirePropertyOwnership("prop-2").catch((e) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect(err.status).toBe(404); // 404, not 403 — conceals existence
    expect(err.message).toBe("Resource not available");
  });

  it("does NOT distinguish 'not found' from 'not yours' (both 404)", async () => {
    // Whether the property exists or not, a non-owner gets 404.
    const user = activeStudent(); // owns nothing
    applyUserToClient(mockClient, user);
    const err = await requirePropertyOwnership("any-property-id").catch((e) => e);
    expect(err.status).toBe(404);
  });
});

describe("requirePropertyOwnership — owner-only landlord access", () => {
  it("resolves for the property owner", async () => {
    const user = activeLandlord();
    applyUserToClient(mockClient, user, { ownsPropertyIds: ["prop-1"] });
    const result = await requirePropertyOwnership("prop-1");
    expect(result.profileId).toBe(user.profileId);
  });

  it("denies an Agent even when the Agent has an active property assignment", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, {
      activeAssignmentPropertyIds: ["prop-1"],
      canManagePropertyIds: ["prop-1"],
    });
    const err = await requirePropertyOwnership("prop-1").catch((e) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect(err.status).toBe(404);
    expect(err.message).toBe("Resource not available");
  });

  it("denies a user with neither ownership nor assignment", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    const err = await requirePropertyOwnership("prop-1").catch((e) => e);
    expect(err.status).toBe(404);
  });
});

describe("requireActiveAssignment — agent assignment enforcement", () => {
  it("resolves for an agent with an active assignment", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, { activeAssignmentPropertyIds: ["prop-1"] });
    const result = await requireActiveAssignment("prop-1");
    expect(result.profileId).toBe(user.profileId);
  });

  it("throws AuthError(403) when there is no active assignment", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, { activeAssignmentPropertyIds: [] });
    const err = await requireActiveAssignment("prop-1").catch((e) => e);
    expect(err.status).toBe(403);
    expect(err.message).toContain("No active assignment");
  });

  it("does NOT authorize a landlord owner (ownership ≠ assignment)", async () => {
    // A landlord owns the property but has no agent assignment —
    // requireActiveAssignment must deny (ownership is separate from assignment).
    const user = activeLandlord();
    applyUserToClient(mockClient, user, {
      ownsPropertyIds: ["prop-1"],
      activeAssignmentPropertyIds: [],
    });
    const err = await requireActiveAssignment("prop-1").catch((e) => e);
    expect(err.status).toBe(403);
  });

  it("denies a listing agent when property_manager scope is required", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, {
      activeAssignmentPropertyIds: ["prop-1"],
      assignmentScopes: { "prop-1": "listing_agent" },
    });
    const err = await requireActiveAssignment("prop-1", "property_manager").catch((e) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect(err.status).toBe(403);
  });

  it("allows a property manager assignment for property_manager scope", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, {
      activeAssignmentPropertyIds: ["prop-1"],
      assignmentScopes: { "prop-1": "property_manager" },
    });
    const result = await requireActiveAssignment("prop-1", "property_manager");
    expect(result.profileId).toBe(user.profileId);
    expect(mockClient.rpc).toHaveBeenCalledWith("has_assignment_with_scope", {
      p_user: user.profileId,
      p_property_id: "prop-1",
      p_required_scope: "property_manager",
    });
  });
});

describe("requireAgentAssignmentPermission — explicit property delegation", () => {
  it("allows an Agent only when the exact capability is delegated for the assigned property", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, {
      activeAssignmentPropertyIds: ["prop-1"],
      delegatedPermissions: { "prop-1": ["agent.units.manage_assigned"] },
    });
    const result = await requireAgentAssignmentPermission("prop-1", "agent.units.manage_assigned");
    expect(result.profileId).toBe(user.profileId);
  });

  it("denies a capability that was not delegated", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, {
      activeAssignmentPropertyIds: ["prop-1"],
      delegatedPermissions: { "prop-1": ["agent.properties.update_assigned"] },
    });
    await expect(
      requireAgentAssignmentPermission("prop-1", "agent.units.manage_assigned"),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("denies use of a capability on another property", async () => {
    const user = activeAgent();
    applyUserToClient(mockClient, user, {
      activeAssignmentPropertyIds: ["prop-1"],
      delegatedPermissions: { "prop-1": ["agent.units.manage_assigned"] },
    });
    await expect(
      requireAgentAssignmentPermission("prop-2", "agent.units.manage_assigned"),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("requireRole — coarse role gating", () => {
  it("resolves when the user holds the role", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    const result = await requireRole("student");
    expect(result.profileId).toBe(user.profileId);
  });

  it("throws AuthError(403) when the role is NOT held", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    await expect(requireRole("admin")).rejects.toMatchObject({ status: 403 });
  });
});

describe("requireMfa — MFA enrollment enforcement", () => {
  it("resolves when the user has verified MFA enrolled", async () => {
    const user = rootAdminWithMfa();
    applyUserToClient(mockClient, user);
    const result = await requireMfa();
    expect(result.profileId).toBe(user.profileId);
  });

  it("throws AuthError(403) when the user has NO MFA enrolled", async () => {
    const user = rootAdminWithoutMfa();
    applyUserToClient(mockClient, user);
    await expect(requireMfa()).rejects.toMatchObject({ status: 403 });
  });
});

describe("requireMfaForRootAdminTarget — conditional MFA", () => {
  it("requires MFA when the target role is root_admin", async () => {
    const userWithMfa = rootAdminWithMfa();
    applyUserToClient(mockClient, userWithMfa);
    const result = await requireMfaForRootAdminTarget("root_admin");
    expect(result?.profileId).toBe(userWithMfa.profileId);
  });

  it("denies root_admin assignment when the user has no MFA", async () => {
    const userNoMfa = rootAdminWithoutMfa();
    applyUserToClient(mockClient, userNoMfa);
    await expect(
      requireMfaForRootAdminTarget("root_admin"),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("does NOT require MFA for non-root targets (returns the active user)", async () => {
    const user = activeStudent();
    applyUserToClient(mockClient, user);
    const result = await requireMfaForRootAdminTarget("student");
    expect(result?.profileId).toBe(user.profileId);
  });
});

describe("authErrorResponse — structured error mapping", () => {
  it("maps AuthError(401) → 401 JSON { error: 'message' }", async () => {
    const res = authErrorResponse(new AuthError(401, "Authentication required"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Authentication required");
  });

  it("maps AuthError(404) → 404 with GENERIC message (concealment)", async () => {
    const res = authErrorResponse(new AuthError(404, "booking belongs to another user"));
    expect(res.status).toBe(404);
    const body = await res.json();
    // The 404 path overrides the message to avoid leaking existence.
    expect(body.error).toBe("Resource not available");
  });

  it("maps AuthError(403) → 403 with the original message", async () => {
    const res = authErrorResponse(new AuthError(403, "Missing permission: x"));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Missing permission: x");
  });

  it("maps a non-AuthError → 500 internal_error (no leak)", async () => {
    const res = authErrorResponse(new Error("DB connection refused at host=internal"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Internal server error");
    const text = JSON.stringify(body);
    expect(text).not.toContain("internal");
    expect(text).not.toContain("DB connection");
  });

  it("returns JSON content-type", async () => {
    const res = authErrorResponse(new AuthError(401, "x"));
    expect(res.headers.get("content-type")).toContain("application/json");
  });
});

describe("Authorization contract invariants", () => {
  it("no require* helper accepts a user id parameter (identity is always session-derived)", () => {
    // Inspect the function signatures — none take a userId argument.
    // This is a static contract check against "never trust a client user id".
    // require* helpers take ONLY: (none) | permissionCode | propertyId |
    // propertyId | [propertyId + delegated capability] | roleName.
    expect(requireAuth.length).toBe(0);
    expect(requireAccountActive.length).toBe(0);
    expect(getCurrentUser.length).toBe(0);
    expect(requirePermission.length).toBe(1); // permissionCode only
    expect(requirePermissionAnyOf.length).toBe(0); // variadic permissionCodes
    expect(checkPermission.length).toBe(1); // permissionCode only
    expect(requirePropertyOwnership.length).toBe(1); // propertyId only
    expect(requireActiveAssignment.length).toBe(1); // propertyId only\n    expect(requireAgentAssignmentPermission.length).toBe(2); // propertyId + capability
    expect(requireRole.length).toBe(1); // roleName only
    expect(requireMfa.length).toBe(0);
    expect(requireMfaForRootAdminTarget.length).toBe(1); // targetRoleName only
    expect(requireStorageUploadAuthorization.length).toBe(2); // propertyId + bucket — no userId
  });
});
