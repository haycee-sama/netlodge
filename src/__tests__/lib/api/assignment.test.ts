import { describe, expect, it } from "vitest";
import { isActiveAgentAssignment, type AgentAssignmentWindow } from "@/lib/api/assignment";

const now = Date.parse("2026-12-09T12:00:00.000Z");
const assignment = (overrides: Partial<AgentAssignmentWindow> = {}): AgentAssignmentWindow => ({
  status: "approved",
  starts_at: "2026-12-09T11:00:00.000Z",
  expires_at: "2026-12-09T13:00:00.000Z",
  revoked_at: null,
  ...overrides,
});

describe("isActiveAgentAssignment", () => {
  it("accepts an approved assignment inside its active window", () => {
    expect(isActiveAgentAssignment(assignment(), now)).toBe(true);
  });

  it("rejects pending, revoked, and expired statuses", () => {
    expect(isActiveAgentAssignment(assignment({ status: "pending" }), now)).toBe(false);
    expect(isActiveAgentAssignment(assignment({ status: "revoked" }), now)).toBe(false);
    expect(isActiveAgentAssignment(assignment({ status: "expired" }), now)).toBe(false);
  });

  it("rejects an approved row carrying a revocation timestamp", () => {
    expect(isActiveAgentAssignment(assignment({ revoked_at: "2026-12-09T11:30:00.000Z" }), now)).toBe(false);
  });

  it("rejects an assignment before its start time", () => {
    expect(isActiveAgentAssignment(assignment({ starts_at: "2026-12-09T12:01:00.000Z" }), now)).toBe(false);
  });

  it("rejects an assignment after its expiry time", () => {
    expect(isActiveAgentAssignment(assignment({ expires_at: "2026-12-09T11:59:59.999Z" }), now)).toBe(false);
  });

  it("supports open-ended assignment windows", () => {
    expect(isActiveAgentAssignment(assignment({ starts_at: null, expires_at: null }), now)).toBe(true);
  });

  it("fails closed for malformed timestamps", () => {
    expect(isActiveAgentAssignment(assignment({ starts_at: "not-a-date" }), now)).toBe(false);
    expect(isActiveAgentAssignment(assignment({ expires_at: "not-a-date" }), now)).toBe(false);
  });
});
