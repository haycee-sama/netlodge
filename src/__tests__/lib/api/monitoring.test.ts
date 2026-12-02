/**
 * API-3 Final Closure, Workstream B4 — monitoring signal classification tests.
 * ===========================================================================
 * Verifies the pure-function signal classifier produces stable signal codes
 * + severity for the operationally interesting events, and returns null for
 * expected business outcomes (4xx, ignored, duplicate). Alert DELIVERY is
 * NOT CONFIGURED — these tests prove the CLASSIFICATION layer only.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  classifySignal,
  isCronRunMissed,
  classifyWorkerStuckWork,
} from "@/lib/api/monitoring";

describe("B4. classifySignal — cron execution failures", () => {
  it("classifies a cron scan_failed as cron.execution_failure / critical", () => {
    const s = classifySignal("risk-scan.scan_failed", "failed", 500);
    expect(s).toEqual({ signal: "cron.execution_failure", severity: "critical", category: "cron" });
  });
  it("classifies reconciliation.query_failed as cron.execution_failure", () => {
    const s = classifySignal("reconciliation.unallocated_query_failed", undefined, 500);
    expect(s?.signal).toBe("cron.execution_failure");
    expect(s?.severity).toBe("critical");
  });
  it("classifies a cron blocked safety gate as cron.execution_failure / warning", () => {
    const s = classifySignal("process-agent-commissions.blocked", undefined, 200);
    expect(s?.signal).toBe("cron.execution_failure");
    expect(s?.severity).toBe("warning");
  });
});

describe("B4. classifySignal — webhook failures", () => {
  it("classifies an invalid signature as webhook.signature_failure / warning", () => {
    const s = classifySignal("webhook.invalid_signature", "ignored");
    // invalid_signature returns early as a warning signal (attack indicator).
    expect(s?.signal).toBe("webhook.signature_failure");
    expect(s?.severity).toBe("warning");
  });
  it("classifies a webhook insert_failed as webhook.processing_failure / critical", () => {
    const s = classifySignal("webhook.insert_failed", undefined, 500);
    expect(s?.signal).toBe("webhook.processing_failure");
    expect(s?.severity).toBe("critical");
  });
  it("does NOT classify a duplicate webhook as a signal (expected)", () => {
    expect(classifySignal("webhook.duplicate", "duplicate", 200)).toBeNull();
  });
});

describe("B4. classifySignal — worker + security-drift", () => {
  it("classifies a worker unhandled_error as worker.failure / critical", () => {
    const s = classifySignal("notification-worker.unhandled_error", undefined, 500);
    expect(s?.signal).toBe("worker.failure");
  });
  it("classifies security-drift check failure as security_drift.check_failure / critical", () => {
    const s = classifySignal("security_drift.rls_check_failed", undefined, 500);
    expect(s?.signal).toBe("security_drift.check_failure");
    expect(s?.severity).toBe("critical");
  });
});

describe("B4. classifySignal — expected outcomes are NOT signals", () => {
  it("a 404 is not a signal (expected not-found)", () => {
    expect(classifySignal("some.lookup", undefined, 404)).toBeNull();
  });
  it("a 401 is not a signal (expected unauthenticated)", () => {
    expect(classifySignal("some.auth", undefined, 401)).toBeNull();
  });
  it("a 403 is not a signal (expected unauthorized)", () => {
    expect(classifySignal("some.authz", undefined, 403)).toBeNull();
  });
  it("a 400 validation failure is not a signal", () => {
    expect(classifySignal("some.validate", undefined, 400)).toBeNull();
  });
  it("an idle worker outcome is not a signal", () => {
    expect(classifySignal("notification-worker.idle", "idle", 200)).toBeNull();
  });
});

describe("B4. classifySignal — 5xx API responses", () => {
  it("a generic 500 is api.5xx / critical", () => {
    const s = classifySignal("some.route", undefined, 500);
    expect(s?.signal).toBe("api.5xx");
  });
  it("a 502 is api.5xx / critical", () => {
    const s = classifySignal("some.route", undefined, 502);
    expect(s?.signal).toBe("api.5xx");
  });
});

describe("B4. cron missed-run detection", () => {
  it("flags a run missed when gap > 1.5x schedule interval", () => {
    // daily cron (86400s); 1.5x = 129600s.
    // gap of 120000s (< 1.5x) is NOT missed.
    expect(isCronRunMissed(120000, 86400)).toBe(false);
    // gap of 140000s (> 1.5x) IS missed.
    expect(isCronRunMissed(140000, 86400)).toBe(true);
  });
});

describe("B4. worker stuck-work classification", () => {
  it("below threshold is not a signal", () => {
    expect(classifyWorkerStuckWork(5, 10)).toBeNull();
  });
  it("at/above threshold is worker.stuck_work / critical", () => {
    const s = classifyWorkerStuckWork(10, 10);
    expect(s?.signal).toBe("worker.stuck_work");
    expect(s?.severity).toBe("critical");
  });
});
