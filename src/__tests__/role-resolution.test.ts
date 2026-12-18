import { describe, expect, it } from "vitest";
import { activeRoleExpiryFilter, resolvePrimaryRole } from "@/lib/auth/role-resolution";

describe("resolvePrimaryRole", () => {
  it("returns null when there are no active role names", () => {
    expect(resolvePrimaryRole([])).toBeNull();
  });

  it("prefers the highest-priority administrative role over marketplace roles", () => {
    expect(resolvePrimaryRole(["student", "landlord", "super_admin"])).toBe("super_admin");
  });

  it("keeps root admin distinct and higher priority than super admin", () => {
    expect(resolvePrimaryRole(["super_admin", "root_admin"])).toBe("root_admin");
  });

  it("normalizes the database support_admin role to the application support_staff role", () => {
    expect(resolvePrimaryRole(["support_admin"])).toBe("support_staff");
  });

  it("ignores unknown database role names instead of granting a fallback role", () => {
    expect(resolvePrimaryRole(["property_manager", "unknown_role"])).toBeNull();
  });

  it("uses the supplied time when building the unexpired-assignment filter", () => {
    expect(activeRoleExpiryFilter("2026-12-12T10:00:00.000Z"))
      .toBe("expires_at.is.null,expires_at.gt.2026-12-12T10:00:00.000Z");
  });
});
