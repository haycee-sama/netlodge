import { describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";

describe("frontend role affordances mirror least-privilege backend grants", () => {
  it("does not show verification approval to verification officers", () => {
    expect(can("verification_officer", "verification:review")).toBe(true);
    expect(can("verification_officer", "verification:reject")).toBe(true);
    expect(can("verification_officer", "verification:request_documents")).toBe(true);
    expect(can("verification_officer", "verification:approve")).toBe(false);
    expect(can("super_admin", "verification:approve")).toBe(true);
    expect(can("root_admin", "verification:approve")).toBe(true);
  });

  it("exposes the agent identity-verification submission affordance", () => {
    expect(can("agent", "verification:submit")).toBe(true);
    expect(can("student", "verification:submit")).toBe(false);
  });

  it("keeps operations administrators out of super-admin controls", () => {
    expect(can("operations_admin", "operations:properties:moderate")).toBe(true);
    expect(can("operations_admin", "operations:bookings:investigate")).toBe(true);
    expect(can("operations_admin", "admin:manage_roles")).toBe(false);
    expect(can("operations_admin", "finance:refund:approve")).toBe(false);
  });

  it("keeps risk administrators within risk and security capabilities", () => {
    expect(can("risk_admin", "risk:flags:investigate")).toBe(true);
    expect(can("risk_admin", "risk:payments:investigate")).toBe(true);
    expect(can("risk_admin", "admin:manage_users")).toBe(false);
    expect(can("risk_admin", "finance:refund:approve")).toBe(false);
  });

  it("does not expose verification or knowledge-base controls to support staff", () => {
    expect(can("support_staff", "support:view_all")).toBe(true);
    expect(can("support_staff", "support:assign")).toBe(true);
    expect(can("support_staff", "support:manage_kb")).toBe(false);
    expect(can("support_staff", "verification:review")).toBe(false);
  });

  it("exposes only the additional risk review affordances to support supervisors", () => {
    expect(can("support_supervisor", "support:view_all")).toBe(true);
    expect(can("support_supervisor", "risk:flags:read")).toBe(true);
    expect(can("support_supervisor", "risk:flags:resolve")).toBe(true);
    expect(can("support_supervisor", "finance:refund:approve")).toBe(false);
  });

  it("exposes own-ticket support access to marketplace requester roles only", () => {
    expect(can("student", "support:view_own")).toBe(true);
    expect(can("landlord", "support:view_own")).toBe(true);
    expect(can("agent", "support:view_own")).toBe(true);
    expect(can("landlord", "support:view_all")).toBe(false);
    expect(can("agent", "support:view_all")).toBe(false);
  });

  it("keeps the super-admin affordance set inclusive of delegated role workflows", () => {
    expect(can("super_admin", "verification:review")).toBe(true);
    expect(can("super_admin", "operations:properties:moderate")).toBe(true);
    expect(can("super_admin", "risk:flags:resolve")).toBe(true);
    expect(can("super_admin", "finance:refund:approve")).toBe(true);
  });
});
