/**
 * Unit tests for the permission model.
 *
 * These tests verify the can() function and homeRouteForRole() function
 * in src/lib/auth/permissions.ts. These are pure functions with no DB
 * dependency — fast to run, deterministic, and high value.
 *
 * Coverage matches the role taxonomy documented in:
 *   - src/lib/auth/permissions.ts
 *   - NETLODGE_USER_STORY_CATALOGUE.md (Module B, Epic B-1)
 *   - NETLODGE_IMPLEMENTATION_GAP_ANALYSIS.md (GA-AUTH-001 — multi-role users)
 */

import { describe, it, expect } from "vitest";
import { can, homeRouteForRole, roleNavGroups, managerHasPermission } from "@/lib/auth/permissions";
import type { UserRole, ManagerPermission } from "@/lib/types";

describe("can(role, action) — permission matrix", () => {
  describe("student role", () => {
    it("allows booking:view_own", () => {
      expect(can("student", "booking:view_own")).toBe(true);
    });
    it("allows support:view_own", () => {
      expect(can("student", "support:view_own")).toBe(true);
    });
    it("denies property:create", () => {
      expect(can("student", "property:create")).toBe(false);
    });
    it("denies verification:approve", () => {
      expect(can("student", "verification:approve")).toBe(false);
    });
    it("denies admin:manage_users", () => {
      expect(can("student", "admin:manage_users")).toBe(false);
    });
    it("denies payout:approve", () => {
      expect(can("student", "payout:approve")).toBe(false);
    });
  });

  describe("landlord role", () => {
    it("allows property:create", () => {
      expect(can("landlord", "property:create")).toBe(true);
    });
    it("allows property:edit_own", () => {
      expect(can("landlord", "property:edit_own")).toBe(true);
    });
    it("allows room:create", () => {
      expect(can("landlord", "room:create")).toBe(true);
    });
    it("allows staff:manage", () => {
      expect(can("landlord", "staff:manage")).toBe(true);
    });
    it("denies property:edit_assigned (that's a manager action)", () => {
      expect(can("landlord", "property:edit_assigned")).toBe(false);
    });
    it("denies booking:view_all", () => {
      expect(can("landlord", "booking:view_all")).toBe(false);
    });
  });

  describe("manager role", () => {
    it("allows property:edit_assigned", () => {
      expect(can("manager", "property:edit_assigned")).toBe(true);
    });
    it("allows room:bulk_edit", () => {
      expect(can("manager", "room:bulk_edit")).toBe(true);
    });
    it("allows inspection:record", () => {
      expect(can("manager", "inspection:record")).toBe(true);
    });
    it("denies property:create (only landlords create properties)", () => {
      expect(can("manager", "property:create")).toBe(false);
    });
    it("denies property:edit_own (managers don't own properties)", () => {
      expect(can("manager", "property:edit_own")).toBe(false);
    });
  });

  describe("agent role", () => {
    it("allows enquiry:manage", () => {
      expect(can("agent", "enquiry:manage")).toBe(true);
    });
    it("allows referral:view", () => {
      expect(can("agent", "referral:view")).toBe(true);
    });
    it("allows booking:view_assigned", () => {
      expect(can("agent", "booking:view_assigned")).toBe(true);
    });
    it("denies room:create", () => {
      expect(can("agent", "room:create")).toBe(false);
    });
    it("denies room:price_override", () => {
      expect(can("agent", "room:price_override")).toBe(false);
    });
  });

  describe("verification_officer role", () => {
    it("allows verification:review", () => {
      expect(can("verification_officer", "verification:review")).toBe(true);
    });
    it("allows verification:approve", () => {
      expect(can("verification_officer", "verification:approve")).toBe(true);
    });
    it("allows verification:reject", () => {
      expect(can("verification_officer", "verification:reject")).toBe(true);
    });
    it("denies payout:approve (officers don't touch finance)", () => {
      expect(can("verification_officer", "payout:approve")).toBe(false);
    });
    it("denies admin:manage_users", () => {
      expect(can("verification_officer", "admin:manage_users")).toBe(false);
    });
  });

  describe("support_staff role", () => {
    it("allows support:view_all", () => {
      expect(can("support_staff", "support:view_all")).toBe(true);
    });
    it("allows support:assign", () => {
      expect(can("support_staff", "support:assign")).toBe(true);
    });
    it("allows support:reply_as_staff", () => {
      expect(can("support_staff", "support:reply_as_staff")).toBe(true);
    });
    it("denies verification:approve (support can flag, not approve)", () => {
      expect(can("support_staff", "verification:approve")).toBe(false);
    });
  });

  describe("finance_admin role", () => {
    it("allows finance:view_all", () => {
      expect(can("finance_admin", "finance:view_all")).toBe(true);
    });
    it("allows payout:approve", () => {
      expect(can("finance_admin", "payout:approve")).toBe(true);
    });
    it("allows finance:refund:approve", () => {
      expect(can("finance_admin", "finance:refund:approve")).toBe(true);
    });
    it("allows finance:reconcile", () => {
      expect(can("finance_admin", "finance:reconcile")).toBe(true);
    });
    it("denies admin:manage_users (super_admin only)", () => {
      expect(can("finance_admin", "admin:manage_users")).toBe(false);
    });
    it("denies admin:manage_settings (super_admin only)", () => {
      expect(can("finance_admin", "admin:manage_settings")).toBe(false);
    });
  });

  describe("super_admin role", () => {
    it("allows admin:manage_users", () => {
      expect(can("super_admin", "admin:manage_users")).toBe(true);
    });
    it("allows admin:manage_settings", () => {
      expect(can("super_admin", "admin:manage_settings")).toBe(true);
    });
    it("allows admin:view_audit", () => {
      expect(can("super_admin", "admin:view_audit")).toBe(true);
    });
    it("inherits finance_admin's read access (finance:view_all)", () => {
      expect(can("super_admin", "finance:view_all")).toBe(true);
    });
    it("inherits verification oversight (verification:review)", () => {
      expect(can("super_admin", "verification:review")).toBe(true);
    });
    // super_admin does NOT have payout:approve (by design — separation of duties)
    it("does NOT have payout:approve (separation of duties)", () => {
      expect(can("super_admin", "payout:approve")).toBe(false);
    });
    it("does NOT have finance:refund:approve (separation of duties)", () => {
      expect(can("super_admin", "finance:refund:approve")).toBe(false);
    });
  });

  describe("edge cases", () => {
    it("returns false for undefined role", () => {
      expect(can(undefined, "booking:view_own")).toBe(false);
    });
    it("returns false for unknown action", () => {
      // @ts-expect-error — testing runtime safety against unknown actions
      expect(can("student", "nonexistent:action")).toBe(false);
    });
  });
});

describe("homeRouteForRole(role)", () => {
  it("returns /student for student", () => {
    expect(homeRouteForRole("student")).toBe("/student");
  });
  it("returns /landlord for landlord", () => {
    expect(homeRouteForRole("landlord")).toBe("/landlord");
  });
  it("returns /manager for manager", () => {
    expect(homeRouteForRole("manager")).toBe("/manager");
  });
  it("returns /agent for agent", () => {
    expect(homeRouteForRole("agent")).toBe("/agent");
  });
  it("returns /admin/verification for verification_officer", () => {
    expect(homeRouteForRole("verification_officer")).toBe("/admin/verification");
  });
  it("returns /admin/support for support_staff", () => {
    expect(homeRouteForRole("support_staff")).toBe("/admin/support");
  });
  it("returns /admin/finance for finance_admin", () => {
    expect(homeRouteForRole("finance_admin")).toBe("/admin/finance");
  });
  it("returns /admin for super_admin (NOT /student/onboarding)", () => {
    // This is the regression test for GA-AUTH-001: super_admin must
    // land on /admin, never be redirected to /student/onboarding.
    expect(homeRouteForRole("super_admin")).toBe("/admin");
  });
});

describe("roleNavGroups(role)", () => {
  it("returns nav for student", () => {
    const groups = roleNavGroups("student");
    expect(groups.length).toBeGreaterThan(0);
    expect(groups[0].items.some(i => i.href === "/student")).toBe(true);
  });

  it("returns nav for super_admin with Platform + Configuration + Trust groups", () => {
    const groups = roleNavGroups("super_admin");
    const groupLabels = groups.map(g => g.label).filter(Boolean);
    expect(groupLabels).toContain("Platform");
    expect(groupLabels).toContain("Configuration");
    expect(groupLabels).toContain("Trust & system");
    // super_admin should have /admin (overview) as first item
    const firstItem = groups[0].items[0];
    expect(firstItem.href).toBe("/admin");
  });

  it("returns empty array for unknown role", () => {
    // @ts-expect-error — testing runtime behavior for unknown role
    expect(roleNavGroups("nonexistent_role")).toEqual([]);
  });

  // Regression test for the "Get started" nav visibility rule.
  // The landlord's "Get started" onboarding item must declare a
  // `hideWhen` predicate that returns true when `landlordVerified === true`.
  // The role-shell evaluates this against a count of the landlord's
  // approved properties. The property-creation wizard's per-property
  // verification step (Step 5 — submitPropertyForVerification) is a
  // separate code path and must NOT be affected by this toggle.
  it("landlord 'Get started' nav item hides when landlordVerified is true", () => {
    const groups = roleNavGroups("landlord");
    const getStarted = groups[0].items.find((i) => i.href === "/landlord/onboarding");
    expect(getStarted).toBeDefined();
    expect(typeof getStarted?.hideWhen).toBe("function");
    // Unverified landlord → item visible
    expect(getStarted!.hideWhen!({ landlordVerified: false })).toBe(false);
    expect(getStarted!.hideWhen!({})).toBe(false); // safe default — unknown => visible
    // Verified landlord → item hidden
    expect(getStarted!.hideWhen!({ landlordVerified: true })).toBe(true);
  });

  it("only the landlord 'Get started' item declares hideWhen (no surprise hiding)", () => {
    const groups = roleNavGroups("landlord");
    const withHideWhen = groups[0].items.filter((i) => i.hideWhen);
    expect(withHideWhen.length).toBe(1);
    expect(withHideWhen[0].href).toBe("/landlord/onboarding");
  });
});

describe("managerHasPermission(permissions, permission)", () => {
  it("returns true when permission is in list", () => {
    const perms: ManagerPermission[] = ["room:bulk_edit", "room:price_override"];
    expect(managerHasPermission(perms, "room:bulk_edit")).toBe(true);
    expect(managerHasPermission(perms, "room:price_override")).toBe(true);
  });
  it("returns false when permission is not in list", () => {
    const perms: ManagerPermission[] = ["room:bulk_edit"];
    expect(managerHasPermission(perms, "room:price_override")).toBe(false);
  });
  it("returns false for empty list", () => {
    expect(managerHasPermission([], "room:bulk_edit")).toBe(false);
  });
});
