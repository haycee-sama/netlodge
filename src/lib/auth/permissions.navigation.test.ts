import { describe, expect, it } from "vitest";
import { roleNavGroups } from "./permissions";

describe("role navigation", () => {
  it("gives Root Admin only the dedicated governance destinations", () => {
    const hrefs = roleNavGroups("root_admin").flatMap((group) =>
      group.items.map((item) => item.href),
    );

    expect(hrefs).toEqual([
      "/admin",
      "/admin/root-governance",
      "/admin/system-health",
    ]);
  });

  it("keeps every supported role menu non-empty and free of duplicate destinations", () => {
    const roles = [
      "student",
      "landlord",
      "agent",
      "support_staff",
      "support_supervisor",
      "finance_admin",
      "operations_admin",
      "risk_admin",
      "verification_officer",
      "super_admin",
      "root_admin",
    ] as const;

    for (const role of roles) {
      const hrefs = roleNavGroups(role).flatMap((group) =>
        group.items.map((item) => item.href),
      );
      expect(hrefs.length, `${role} should have navigation destinations`).toBeGreaterThan(0);
      expect(new Set(hrefs).size, `${role} should not duplicate navigation destinations`).toBe(hrefs.length);
    }
  });
});
