/**
 * Active property-agent assignment window checks.
 *
 * A row is usable only while approved, not revoked, and inside its optional
 * start/expiry window. Invalid timestamps fail closed.
 */
export interface AgentAssignmentWindow {
  status: string;
  starts_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

export function isActiveAgentAssignment(
  assignment: AgentAssignmentWindow,
  now = Date.now(),
): boolean {
  if (assignment.status !== "approved" || assignment.revoked_at) return false;

  const startsAt = assignment.starts_at === null ? null : Date.parse(assignment.starts_at);
  const expiresAt = assignment.expires_at === null ? null : Date.parse(assignment.expires_at);

  if (startsAt !== null && (!Number.isFinite(startsAt) || startsAt > now)) return false;
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt < now)) return false;
  return true;
}
