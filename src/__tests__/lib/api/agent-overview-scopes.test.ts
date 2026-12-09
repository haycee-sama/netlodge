import { describe, expect, it } from "vitest";
import { getAgentOverviewPropertyScopes } from "@/lib/api/agent-overview-scopes";

describe("getAgentOverviewPropertyScopes", () => {
  it("does not expose booking or reporting aggregates to a maintenance-only Agent", () => {
    const scopes = getAgentOverviewPropertyScopes(
      [{ id: "a1", property_id: "property-1" }],
      [{ assignment_id: "a1", permission_code: "agent.maintenance.read_assigned" }],
    );

    expect(scopes.unitPropertyIds).toEqual(["property-1"]);
    expect(scopes.bookingPropertyIds).toEqual([]);
    expect(scopes.reportPropertyIds).toEqual([]);
  });

  it("limits booking aggregates to properties with booking coordination or reporting grants", () => {
    const scopes = getAgentOverviewPropertyScopes(
      [
        { id: "a1", property_id: "property-1" },
        { id: "a2", property_id: "property-2" },
        { id: "a3", property_id: "property-3" },
      ],
      [
        { assignment_id: "a1", permission_code: "agent.bookings.coordinate_assigned" },
        { assignment_id: "a2", permission_code: "agent.operations.reports.read_assigned" },
        { assignment_id: "a3", permission_code: "agent.properties.update_assigned" },
      ],
    );

    expect(scopes.bookingPropertyIds).toEqual(["property-1", "property-2"]);
    expect(scopes.reportPropertyIds).toEqual(["property-2"]);
    expect(scopes.unitPropertyIds).toEqual(["property-2"]);
  });

  it("does not transfer grants across properties or assignments", () => {
    const scopes = getAgentOverviewPropertyScopes(
      [
        { id: "a1", property_id: "property-1" },
        { id: "a2", property_id: "property-2" },
      ],
      [{ assignment_id: "a1", permission_code: "agent.operations.reports.read_assigned" }],
    );

    expect(scopes.bookingPropertyIds).toEqual(["property-1"]);
    expect(scopes.reportPropertyIds).toEqual(["property-1"]);
    expect(scopes.unitPropertyIds).toEqual(["property-1"]);
  });
});
