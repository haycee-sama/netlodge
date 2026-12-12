import type { UserRole } from "@/lib/types";

/**
 * Database role names are normalized at the authentication boundary.
 * Keep this mapping and priority in one place so password sign-in and session
 * restoration cannot resolve the same account differently.
 */
const ROLE_PRIORITY = [
  "root_admin",
  "super_admin",
  "finance_admin",
  "operations_admin",
  "risk_admin",
  "support_supervisor",
  "support_admin",
  "verification_officer",
  "landlord",
  "agent",
  "student",
] as const;

const DATABASE_ROLE_TO_APP_ROLE: Record<(typeof ROLE_PRIORITY)[number], UserRole> = {
  root_admin: "root_admin",
  super_admin: "super_admin",
  finance_admin: "finance_admin",
  operations_admin: "operations_admin",
  risk_admin: "risk_admin",
  support_supervisor: "support_supervisor",
  support_admin: "support_staff",
  verification_officer: "verification_officer",
  landlord: "landlord",
  agent: "agent",
  student: "student",
};

/**
 * Select one deterministic primary workspace role from currently active
 * database assignments. Unknown role names are ignored, never elevated.
 */
export function resolvePrimaryRole(roleNames: readonly string[]): UserRole | null {
  const activeNames = new Set(roleNames);
  const databaseRole = ROLE_PRIORITY.find((name) => activeNames.has(name));
  return databaseRole ? DATABASE_ROLE_TO_APP_ROLE[databaseRole] : null;
}

/** PostgREST OR expression used to exclude expired active assignments. */
export function activeRoleExpiryFilter(now = new Date().toISOString()): string {
  return `expires_at.is.null,expires_at.gt.${now}`;
}
