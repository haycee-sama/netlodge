/**
 * Auth fixture factory for Vitest unit tests.
 * ===========================================================================
 * Generates the mock return values that the SQL SECURITY DEFINER RPCs would
 * return for various user states. These mirror the REAL database behaviour
 * documented in API_DATABASE_DEPENDENCY_MAP.md — they do NOT invent roles or
 * permissions.
 *
 * Roles (from bootstrap): student, landlord, manager, agent,
 *   verification_officer, support_staff, finance_admin, risk_admin,
 *   super_admin, root_admin, support_supervisor.
 *
 * The RPCs mocked here are the authoritative authz checks:
 *   self_profile_id, is_account_active, has_permission, has_role,
 *   owns_property, can_manage_property, has_active_assignment,
 *   has_verified_mfa.
 */
import type { MockSupabaseClient, MockUser } from "./mock-supabase";

export type AccountStatus =
  | "active"
  | "suspended"
  | "deactivated"
  | "banned";

export interface FixtureUser {
  authUser: MockUser;
  profileId: string;
  status: AccountStatus;
  roles: string[];
  permissions: string[];
  mfaEnrolled: boolean;
}

let counter = 0;
function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}-${Date.now().toString(36)}`;
}

/** Build a fixture user with given attributes. */
export function fixtureUser(opts: {
  status?: AccountStatus;
  roles?: string[];
  permissions?: string[];
  mfaEnrolled?: boolean;
  email?: string;
}): FixtureUser {
  const status = opts.status ?? "active";
  const profileId = nextId("profile");
  return {
    authUser: { id: nextId("auth"), email: opts.email ?? `u${counter}@test.netlodge` },
    profileId,
    status,
    roles: opts.roles ?? [],
    permissions: opts.permissions ?? [],
    mfaEnrolled: opts.mfaEnrolled ?? false,
  };
}

/** Active student fixture. */
export function activeStudent(permissions: string[] = ["student.bookings.read_own"]): FixtureUser {
  return fixtureUser({ status: "active", roles: ["student"], permissions });
}

/** Active landlord fixture (owns a property). */
export function activeLandlord(permissions: string[] = ["landlord.properties.read_own"]): FixtureUser {
  return fixtureUser({ status: "active", roles: ["landlord"], permissions });
}

/** Active agent fixture (has an active assignment). */
export function activeAgent(permissions: string[] = ["agent.properties.read_assigned"]): FixtureUser {
  return fixtureUser({ status: "active", roles: ["agent"], permissions });
}

/** Suspended user fixture. */
export function suspendedUser(roles: string[] = ["student"]): FixtureUser {
  return fixtureUser({ status: "suspended", roles });
}

/** Unverified user (active but no verification — for verification-gated flows). */
export function unverifiedUser(roles: string[] = ["landlord"]): FixtureUser {
  return fixtureUser({ status: "active", roles });
}

/** Root admin with MFA enrolled. */
export function rootAdminWithMfa(): FixtureUser {
  return fixtureUser({
    status: "active",
    roles: ["root_admin"],
    permissions: ["admin.roles.assign_root"],
    mfaEnrolled: true,
  });
}

/** Root admin WITHOUT MFA (should be denied root_admin operations). */
export function rootAdminWithoutMfa(): FixtureUser {
  return fixtureUser({
    status: "active",
    roles: ["root_admin"],
    permissions: ["admin.roles.assign_root"],
    mfaEnrolled: false,
  });
}

/** Super admin (not root) — can manage users/roles but not assign root_admin. */
export function superAdmin(): FixtureUser {
  return fixtureUser({
    status: "active",
    roles: ["super_admin"],
    permissions: ["admin.users.manage", "admin.roles.assign"],
  });
}

/** Finance admin — can approve refunds/payouts (separation of duties). */
export function financeAdmin(): FixtureUser {
  return fixtureUser({
    status: "active",
    roles: ["finance_admin"],
    permissions: ["admin.finance.refund.approve", "admin.finance.payout.approve"],
  });
}

/**
 * Configure a mock Supabase client so that the authz RPCs return values
 * matching the fixture user. This is the bridge between a FixtureUser and
 * the mocked require* helpers.
 */
export function applyUserToClient(
  client: MockSupabaseClient,
  user: FixtureUser,
  opts: {
    /** Property ids this user owns (for owns_property). */
    ownsPropertyIds?: string[];
    /** Property ids this user can manage (owns OR has active assignment). */
    canManagePropertyIds?: string[];
    /** Property ids with an active agent assignment. */
    activeAssignmentPropertyIds?: string[];
    assignmentScopes?: Record<string, "listing_agent" | "property_manager" | "full_authorized_manager">;\n    delegatedPermissions?: Record<string, string[]>;
  } = {},
) {
  const rpcConfig: Record<string, { data: unknown; error: null }> = {
    self_profile_id: { data: user.profileId, error: null },
    is_account_active: { data: user.status === "active", error: null },
    has_permission: {
      // args: { p_user, p_permission } — we check the permission list.
      // The mock rpc fn below reads this dynamically, but for the static
      // config we store the user's permission set and the rpc wrapper
      // resolves per-call. We store a sentinel; the real logic is in the
      // rpc override installed by wireRpcResolvers().
      data: false,
      error: null,
    },
    has_role: { data: false, error: null },
    owns_property: { data: false, error: null },
    can_manage_property: { data: false, error: null },
    has_active_assignment: { data: false, error: null },
    has_assignment_with_scope: { data: false, error: null },
    has_verified_mfa: { data: user.mfaEnrolled, error: null },
  };
  Object.assign(client.__rpcConfig, rpcConfig);

  // Override rpc to resolve per-call based on the fixture user + opts.
  const perms = new Set(user.permissions);
  const roles = new Set(user.roles);
  const owns = new Set(opts.ownsPropertyIds ?? []);
  const manages = new Set([
    ...(opts.ownsPropertyIds ?? []),
    ...(opts.canManagePropertyIds ?? []),
  ]);
  const assigns = new Set(opts.activeAssignmentPropertyIds ?? []);
  const assignmentScopes = opts.assignmentScopes ?? {};
  const delegatedPermissions = opts.delegatedPermissions ?? {};
  const scopeRank = { listing_agent: 1, property_manager: 2, full_authorized_manager: 3 } as const;

  client.rpc.mockImplementation(async (name: string, args?: Record<string, unknown>) => {
    switch (name) {
      case "self_profile_id":
        return { data: user.profileId, error: null };
      case "is_account_active":
        return { data: user.status === "active", error: null };
      case "has_permission":
        return { data: perms.has(args?.p_permission as string), error: null };
      case "has_role":
        return { data: roles.has(args?.p_role as string), error: null };
      case "owns_property":
        return { data: owns.has(args?.p_property_id as string), error: null };
      case "can_manage_property":
        return { data: manages.has(args?.p_property_id as string), error: null };
      case "has_active_assignment":
        return { data: assigns.has(args?.p_property_id as string), error: null };
      case "has_agent_assignment_permission": {
        const propertyId = args?.p_property_id as string;
        const permissionCode = args?.p_permission_code as string;
        return {
          data: roles.has("agent")
            && assigns.has(propertyId)
            && (delegatedPermissions[propertyId] ?? []).includes(permissionCode),
          error: null,
        };
      }
      case "has_assignment_with_scope": {
        const propertyId = args?.p_property_id as string;
        const assignedScope = assignmentScopes[propertyId] ?? "listing_agent";
        const requiredScope = args?.p_required_scope as keyof typeof scopeRank;
        return {
          data: assigns.has(propertyId) && scopeRank[assignedScope] >= (scopeRank[requiredScope] ?? Infinity),
          error: null,
        };
      }
      case "has_verified_mfa":
        return { data: user.mfaEnrolled, error: null };
      default:
        return { data: null, error: null };
    }
  });

  // auth.getUser returns the fixture's auth user.
  client.auth.getUser.mockImplementation(async () => ({
    data: { user: user.authUser },
    error: null,
  }));
}

/** Anonymous user (no session). */
export function anonymousUser(): FixtureUser {
  return {
    authUser: null as unknown as MockUser,
    profileId: "",
    status: "active",
    roles: [],
    permissions: [],
    mfaEnrolled: false,
  };
}
