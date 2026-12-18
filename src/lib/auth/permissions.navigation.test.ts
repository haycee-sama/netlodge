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

  it("does not duplicate destinations within marketplace role navigation", () => {
    for (const role of ["student", "landlord", "agent"] as const) {
      const hrefs = roleNavGroups(role).flatMap((group) =>
        group.items.map((item) => item.href),
      );
      expect(new Set(hrefs).size).toBe(hrefs.length);
    }
  });
});
