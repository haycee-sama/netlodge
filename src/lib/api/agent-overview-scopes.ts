export interface AgentOverviewAssignment {
  id: string;
  property_id: string;
}

export interface AgentOverviewGrant {
  assignment_id: string;
  permission_code: string;
}

export interface AgentOverviewPropertyScopes {
  unitPropertyIds: string[];
  bookingPropertyIds: string[];
  reportPropertyIds: string[];
}

/**
 * Derive service-role aggregate scopes exclusively from effective, property-
 * scoped Agent capabilities returned by get_effective_agent_assignment_permissions.
 */
export function getAgentOverviewPropertyScopes(
  assignments: AgentOverviewAssignment[],
  grants: AgentOverviewGrant[],
): AgentOverviewPropertyScopes {
  const permissionsByAssignment = new Map<string, Set<string>>();
  for (const grant of grants) {
    const codes = permissionsByAssignment.get(grant.assignment_id) ?? new Set<string>();
    codes.add(grant.permission_code);
    permissionsByAssignment.set(grant.assignment_id, codes);
  }

  const hasCapability = (propertyId: string, capability: string) =>
    assignments.some((assignment) =>
      assignment.property_id === propertyId &&
      permissionsByAssignment.get(assignment.id)?.has(capability),
    );
  const propertyIds = Array.from(new Set(assignments.map((assignment) => assignment.property_id)));

  return {
    unitPropertyIds: propertyIds.filter((propertyId) =>
      hasCapability(propertyId, "agent.units.manage_assigned") ||
      hasCapability(propertyId, "agent.maintenance.read_assigned") ||
      hasCapability(propertyId, "agent.inspections.read_assigned") ||
      hasCapability(propertyId, "agent.operations.reports.read_assigned"),
    ),
    bookingPropertyIds: propertyIds.filter((propertyId) =>
      hasCapability(propertyId, "agent.bookings.read_assigned") ||
      hasCapability(propertyId, "agent.bookings.coordinate_assigned") ||
      hasCapability(propertyId, "agent.operations.reports.read_assigned"),
    ),
    reportPropertyIds: propertyIds.filter((propertyId) =>
      hasCapability(propertyId, "agent.operations.reports.read_assigned"),
    ),
  };
}
