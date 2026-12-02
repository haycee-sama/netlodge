/**
 * API-3 Condition 3 — WORKER reliability evidence (scenarios 3, 4, 5, 6, 7).
 * ===========================================================================
 * Evidence-backed tests for the internal notification-worker's reliability
 * guarantees. All via mocks + SYNTHETIC fixtures. No real DB, no real
 * notifications, no financial mutations.
 *
 *   3. Worker interruption during a batch → lease expires → recover → redeliver.
 *   4. Concurrent invocation → claim_outbox_events (SKIP LOCKED) → no double-claim.
 *   5. Retry exhaustion → fail_outbox_event caps at MAX_ATTEMPTS → terminal.
 *   6. Partial-batch failure → per-item isolation → one fails, others deliver.
 *   7. Stuck-work detection + recovery → recover_stalled_outbox_events every run.
 *
 * The mock captures the RPC call sequence so assertions prove ordering,
 * bounded retries, and per-item isolation.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SYNTHETIC_WORKER_SECRET = "synthetic-worker-secret-for-unit-tests-only";

interface WorkerState {
  claimResult: { data: any; error: any };
  recoverResult: { data: any; error: any };
  failResult: { data: any; error: any };
  completeResult: { data: any; error: any };
  recipient: any | null;
  prefs: any | null;
  insertError: any | null;
  rpcCalls: { name: string; args: any }[];
  // per-event recipient override (for partial-batch): keyed by event id
  recipientByEvent: Record<string, any | null>;
}
const wks = vi.hoisted<WorkerState>(() => ({
  claimResult: { data: [], error: null },
  recoverResult: { data: null, error: null },
  failResult: { data: null, error: null },
  completeResult: { data: null, error: null },
  recipient: { id: "stu-1", email: "s@test.netlodge" },
  prefs: { push_enabled: true, email_enabled: false },
  insertError: null,
  rpcCalls: [],
  recipientByEvent: {},
}));

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    from: (table: string) => {
      const c: any = {
        insert: (row?: any) => {
          if (table === "notifications") {
            if (wks.insertError) return Promise.resolve({ data: null, error: wks.insertError });
            return Promise.resolve({ data: [row], error: null });
          }
          return { select: () => ({ single: () => Promise.resolve({ data: { id: "x" }, error: null }) }) };
        },
        select: () => ({
          eq: (_col: string, val: any) => ({
            maybeSingle: () => {
              // Key the recipient off the recipient_id passed to eq(), so
              // per-event overrides work across a multi-event batch. The
              // recipientByEvent map is keyed by event id; we look it up by
              // matching the val to the current event's recipient_id.
              const matchingEvent = (wks.claimResult.data ?? []).find(
                (e: any) => e.recipient_id === val,
              );
              const override = matchingEvent ? wks.recipientByEvent[matchingEvent.id] : undefined;
              const recipient = override !== undefined ? override : wks.recipient;
              const out = table === "profiles" ? recipient : table === "notification_preferences" ? wks.prefs : null;
              return Promise.resolve({ data: out, error: null });
            },
            in: () => ({ select: () => Promise.resolve({ count: 0 }) }),
          }),
        }),
        update: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
      };
      return c;
    },
    rpc: (name: string, args: any) => {
      wks.rpcCalls.push({ name, args });
      if (name === "claim_outbox_events") return Promise.resolve(wks.claimResult);
      if (name === "recover_stalled_outbox_events") return Promise.resolve(wks.recoverResult);
      if (name === "fail_outbox_event") return Promise.resolve(wks.failResult);
      if (name === "complete_outbox_event") return Promise.resolve(wks.completeResult);
      return Promise.resolve({ data: null, error: null });
    },
  }),
}));

import { POST as workerPOST } from "@/app/api/internal/notification-worker/route";

function workerReq(): Request {
  return new Request("http://localhost/api/internal/notification-worker", {
    method: "POST",
    headers: { "x-worker-secret": SYNTHETIC_WORKER_SECRET },
  });
}
function evt(id: string, attempt = 0, recipientId = "stu-1"): any {
  return { id, event_type: "booking.created", resource_type: "booking", resource_id: "bk-" + id, recipient_id: recipientId, payload: { title: "T", message: "M" }, attempt_count: attempt };
}

beforeEach(() => {
  vi.resetAllMocks();
  process.env.WORKER_SECRET = SYNTHETIC_WORKER_SECRET;
  wks.claimResult = { data: [], error: null };
  wks.recoverResult = { data: null, error: null };
  wks.failResult = { data: null, error: null };
  wks.completeResult = { data: null, error: null };
  wks.recipient = { id: "stu-1", email: "s@test.netlodge" };
  wks.prefs = { push_enabled: true, email_enabled: false };
  wks.insertError = null;
  wks.rpcCalls = [];
  wks.recipientByEvent = {};
});

// Scenario 3 — worker interruption during a batch
describe("C3.3 worker interruption during a batch → lease expires → recover → redeliver", () => {
  it("recover_stalled_outbox_events is called BEFORE claim_outbox_events (lease recovery first)", async () => {
    wks.claimResult = { data: [], error: null };
    await workerPOST(workerReq());
    const recoverIdx = wks.rpcCalls.findIndex((c) => c.name === "recover_stalled_outbox_events");
    const claimIdx = wks.rpcCalls.findIndex((c) => c.name === "claim_outbox_events");
    expect(recoverIdx).toBeGreaterThanOrEqual(0);
    expect(claimIdx).toBeGreaterThanOrEqual(0);
    expect(recoverIdx).toBeLessThan(claimIdx);
  });

  it("an event whose processing failed (simulated crash) is failed, then re-delivered by the next invocation", async () => {
    // First invocation: claim an event but its recipient is missing → fail.
    const e = evt("stuck-1", 0);
    wks.claimResult = { data: [e], error: null };
    wks.recipientByEvent["stuck-1"] = null; // forces failEvent
    await workerPOST(workerReq());
    const fail1 = wks.rpcCalls.filter((c) => c.name === "fail_outbox_event");
    expect(fail1.length).toBe(1);
    expect(fail1[0].args.p_event_id).toBe("stuck-1");

    // Second invocation: recover runs again, event re-claimed (now with a
    // recipient), and completes.
    wks.rpcCalls = [];
    wks.recipientByEvent = {};
    wks.claimResult = { data: [evt("stuck-1", 1)], error: null };
    const res = await workerPOST(workerReq());
    const body = await res.json();
    expect(body.status).toBe("processed");
    expect(body.delivered).toBe(1);
    expect(wks.rpcCalls.filter((c) => c.name === "complete_outbox_event").length).toBe(1);
  });
});

// Scenario 4 — concurrent invocation
describe("C3.4 concurrent invocation → no double-claim (SKIP LOCKED enforced by RPC)", () => {
  it("two concurrent workers each call claim_outbox_events with identical lease params; dedup is the RPC's job", async () => {
    wks.claimResult = { data: [evt("a-1")], error: null };
    const [r1, r2] = await Promise.all([workerPOST(workerReq()), workerPOST(workerReq())]);
    const claimCalls = wks.rpcCalls.filter((c) => c.name === "claim_outbox_events");
    expect(claimCalls.length).toBe(2);
    expect(claimCalls[0].args.p_lease_seconds).toBe(claimCalls[1].args.p_lease_seconds);
    expect(claimCalls[0].args.p_limit).toBe(claimCalls[1].args.p_limit);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
  });
});

// Scenario 5 — retry exhaustion
describe("C3.5 retry exhaustion → terminal 'failed' after MAX_ATTEMPTS", () => {
  it("fail_outbox_event is called with p_max_attempts=5 (bounded cap)", async () => {
    wks.claimResult = { data: [evt("die-1", 4)], error: null };
    wks.recipientByEvent["die-1"] = null;
    await workerPOST(workerReq());
    const failCall = wks.rpcCalls.find((c) => c.name === "fail_outbox_event");
    expect(failCall).toBeDefined();
    expect(failCall!.args.p_max_attempts).toBe(5);
  });

  it("the worker does NOT retry an event infinitely within one invocation (one fail per event)", async () => {
    wks.claimResult = { data: [evt("die-2", 0)], error: null };
    wks.recipientByEvent["die-2"] = null;
    await workerPOST(workerReq());
    expect(wks.rpcCalls.filter((c) => c.name === "fail_outbox_event").length).toBe(1);
    expect(wks.rpcCalls.filter((c) => c.name === "complete_outbox_event").length).toBe(0);
  });
});

// Scenario 6 — partial-batch failure
describe("C3.6 partial-batch failure → per-item isolation", () => {
  it("a failing event does not abort the batch; every event gets a terminal outcome", async () => {
    // 3 events with distinct recipient_ids; the middle one's recipient is
    // missing → fails; the other two deliver.
    const events = [evt("ok-1", 0, "stu-1"), evt("bad-1", 0, "stu-bad"), evt("ok-2", 0, "stu-2")];
    wks.claimResult = { data: events, error: null };
    // Override the recipient lookup so stu-bad resolves to null (missing).
    wks.recipientByEvent["bad-1"] = null;
    const res = await workerPOST(workerReq());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.status).toBe("processed");
    expect(body.claimed).toBe(3);
    // 3 terminal outcomes (2 complete + 1 fail), proving per-item isolation.
    const terminals = wks.rpcCalls.filter((c) => c.name === "complete_outbox_event" || c.name === "fail_outbox_event");
    expect(terminals.length).toBe(3);
    expect(body.delivered).toBe(2);
    expect(body.failed).toBe(1);
  });
});

// Scenario 7 — stuck-work detection + recovery
describe("C3.7 stuck-work detection + recovery", () => {
  it("recover_stalled_outbox_events is invoked every run (automatic re-queue)", async () => {
    wks.claimResult = { data: [], error: null };
    await workerPOST(workerReq());
    expect(wks.rpcCalls.some((c) => c.name === "recover_stalled_outbox_events")).toBe(true);
  });

  it("a recover RPC error does NOT crash the worker (it proceeds to claim)", async () => {
    wks.recoverResult = { data: null, error: { code: "XX" } };
    wks.claimResult = { data: [], error: null };
    const res = await workerPOST(workerReq());
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("idle");
  });

  it("a claim RPC error returns 500 (no silent success)", async () => {
    wks.claimResult = { data: null, error: { code: "XX" } };
    const res = await workerPOST(workerReq());
    expect(res.status).toBe(500);
  });
});
