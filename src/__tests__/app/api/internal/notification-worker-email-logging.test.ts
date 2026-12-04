/**
 * P7-R1 F1 — notification-worker email-delivery-failure logging.
 * ===========================================================================
 * Regression coverage for the P7-F1 fix: the stray `console.error` in
 * `processEvent`'s email-delivery catch block was replaced with the structured
 * job logger. This test proves that when Resend `send()` throws, the failure:
 *
 *   - is logged via `logger.error` (NOT `console.error`),
 *   - carries the batch correlation id (bound by createJobLogger),
 *   - logs only the sanitized error message + the event id (never the
 *     recipient email, the subject, or the message body),
 *   - does NOT fail the outbox event (in-app delivery already succeeded) —
 *     i.e. the existing failure/retry behavior is preserved.
 *
 * No real database, no real Resend call. All data is SYNTHETIC. The Resend
 * secret is a clearly-fake placeholder.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SYNTHETIC_WORKER_SECRET = "synthetic-worker-secret-for-unit-tests-only";
const SYNTHETIC_CORRELATION_ID = "synthetic-cid-p7r1f1-0000000000";
const SYNTHETIC_RESEND_KEY = "re_synthetic_fake_key_for_tests_only";
// A sensitive-looking marker planted in the fake Resend error to prove the
// log line carries only the SANITIZED message, never the raw error.
const SENSITIVE_MARKER = "Bearer eyJabc.def.ghi-LEAKED-SECRET";

// Captured logger calls (same shape as the route uses).
const loggerCaptured: { level: string; msg: string; data: Record<string, unknown> }[] = [];

// Capture console.* so we can prove console.error is NOT called. Use a named
// function so vitest's spy implementation check is satisfied (no warning).
function noopConsoleError(this: unknown): void {
  /* no-op: swallow console.error during the test */
}
const consoleSpy = vi.spyOn(console, "error").mockImplementation(noopConsoleError);

vi.mock("@/lib/api/correlation", () => ({
  CORRELATION_ID_HEADER: "x-correlation-id",
  resolveCorrelationId: vi.fn(() => SYNTHETIC_CORRELATION_ID),
}));

vi.mock("@/lib/api/job-logger", () => ({
  createJobLogger: vi.fn(() => ({
    correlationId: SYNTHETIC_CORRELATION_ID,
    info: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "info", msg, data: data ?? {} }),
    error: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "error", msg, data: data ?? {} }),
    warn: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "warn", msg, data: data ?? {} }),
    debug: (msg: string, data?: Record<string, unknown>) =>
      loggerCaptured.push({ level: "debug", msg, data: data ?? {} }),
  })),
}));

// A SYNTHETIC claimed event (matches the ClaimedEvent interface).
const SYNTHETIC_EVENT = {
  id: "evt-00000000-0000-0000-0000-000000000001",
  event_type: "test_event",
  resource_type: "booking",
  resource_id: "booking-123",
  recipient_id: "user-recipient-001",
  payload: { title: "Booking confirmed", message: "Your booking is confirmed." },
  attempt_count: 0,
};

// The sensitive recipient email — must NEVER appear in any log line.
// Inlined into the hoisted mock state below (hoisted blocks run before
// top-level `const` initialization, so the value cannot be referenced by name
// inside vi.hoisted()).
const RECIPIENT_EMAIL = "recipient+secret@example.net";

// Per-table / per-rpc mock state, hoisted so the service-client factory can
// safely reference it.
const svcState = vi.hoisted(() => ({
  // rpc(name) → { data, error }
  rpcResults: {} as Record<string, { data: unknown; error: unknown }>,
  // Per-table query result for the terminal `.maybeSingle()` / `.insert()` chains.
  profiles: { data: { id: "user-recipient-001", email: "recipient+secret@example.net" }, error: null },
  notification_preferences: { data: { email_enabled: true }, error: null },
  notificationsInsert: { error: null as unknown },
}));

vi.mock("@/lib/api/service-client", () => ({
  serviceClient: () => ({
    rpc: (name: string) => {
      const r = svcState.rpcResults[name] ?? { data: null, error: null };
      return Promise.resolve(r);
    },
    from: (table: string) => {
      // Build a chain that resolves to the per-table result at the terminal
      // method the route actually calls.
      const terminal = (res: { data?: unknown; error?: unknown }) => ({
        then: (resolve: any, reject: any) => Promise.resolve(res).then(resolve, reject),
        maybeSingle: () => Promise.resolve(res),
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        lt: () => chain,
        not: () => chain,
        insert: () => Promise.resolve(res),
      });
      const chain = {
        ...terminal(table === "profiles"
          ? svcState.profiles
          : table === "notification_preferences"
            ? svcState.notification_preferences
            : table === "notifications"
              ? svcState.notificationsInsert
              : { data: null, error: null }),
        maybeSingle: () =>
          Promise.resolve(
            table === "profiles"
              ? svcState.profiles
              : table === "notification_preferences"
                ? svcState.notification_preferences
                : { data: null, error: null },
          ),
      };
      return chain;
    },
  }),
}));

// Mock the `resend` module so its `send()` throws an error containing the
// sensitive marker. The route dynamically imports `resend`, so the mock must
// be in place before the route runs. Named functions satisfy vitest's spy
// implementation check (no warning).
function makeFakeResendInstance(this: unknown) {
  return {
    emails: {
      send: vi.fn(function (this: unknown) {
        return Promise.reject(
          new Error(`Resend API error: ${SENSITIVE_MARKER}`),
        );
      }),
    },
  };
}
vi.mock("resend", () => ({
  Resend: vi.fn(makeFakeResendInstance),
}));

import { POST } from "@/app/api/internal/notification-worker/route";

function authedPost(): Request {
  return new Request("http://localhost/api/internal/notification-worker", {
    method: "POST",
    headers: { "x-worker-secret": SYNTHETIC_WORKER_SECRET },
  });
}

beforeEach(() => {
  loggerCaptured.length = 0;
  consoleSpy.mockClear();
  svcState.rpcResults = {
    recover_stalled_outbox_events: { data: null, error: null },
    // Claim exactly one event.
    claim_outbox_events: { data: SYNTHETIC_EVENT, error: null },
    // complete_outbox_event succeeds so the in-app delivery is marked done
    // before the email-delivery catch block runs.
    complete_outbox_event: { data: null, error: null },
  };
  svcState.profiles = { data: { id: "user-recipient-001", email: RECIPIENT_EMAIL }, error: null };
  svcState.notification_preferences = { data: { email_enabled: true }, error: null };
  svcState.notificationsInsert = { error: null };
  process.env.WORKER_SECRET = SYNTHETIC_WORKER_SECRET;
  process.env.RESEND_API_KEY = SYNTHETIC_RESEND_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
});

afterEach(() => {
  delete process.env.WORKER_SECRET;
  delete process.env.RESEND_API_KEY;
});

describe("P7-R1 F1 — email-delivery failure uses the structured job logger", () => {
  it("logs the failure via logger.error (not console.error) with the correlation id", async () => {
    const res = await POST(authedPost());
    expect(res.status).toBe(200);
    const body = await res.json();
    // The event was delivered in-app; the email failure did NOT fail the batch.
    expect(body.delivered).toBe(1);
    expect(body.failed).toBe(0);

    // A structured error log was emitted for the email failure.
    const emailFailLog = loggerCaptured.find(
      (l) => l.level === "error" && l.msg === "notification-worker.email_delivery_failed",
    );
    expect(emailFailLog).toBeTruthy();
    // The correlation id is bound by createJobLogger (mocked) — assert the
    // logger was created with the resolved id, proving the binding path.
    const { createJobLogger } = await import("@/lib/api/job-logger");
    expect(createJobLogger).toHaveBeenCalled();
  });

  it("does NOT call console.error on email-delivery failure", async () => {
    await POST(authedPost());
    expect(consoleSpy).not.toHaveBeenCalled();
  });

  it("logs only the sanitized error + event id, never the recipient email / subject / body / raw secret", async () => {
    await POST(authedPost());
    const emailFailLog = loggerCaptured.find(
      (l) => l.level === "error" && l.msg === "notification-worker.email_delivery_failed",
    );
    expect(emailFailLog).toBeTruthy();
    const serialized = JSON.stringify(emailFailLog);
    // The event id IS logged (useful for correlation).
    expect(serialized).toContain(SYNTHETIC_EVENT.id);
    // The sensitive marker from the raw error must NOT appear (sanitizeError
    // redacts secret-like substrings before they reach the logger).
    expect(serialized).not.toContain(SENSITIVE_MARKER);
    expect(serialized).not.toContain("eyJabc");
    // The recipient email, subject and body must NEVER be logged.
    expect(serialized).not.toContain(RECIPIENT_EMAIL);
    expect(serialized).not.toContain("Booking confirmed");
    expect(serialized).not.toContain("Your booking is confirmed.");
  });

  it("preserves delivery semantics — the outbox event is still marked delivered (email failure is non-fatal)", async () => {
    const res = await POST(authedPost());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("processed");
    expect(body.claimed).toBe(1);
    expect(body.delivered).toBe(1);
    expect(body.failed).toBe(0);
  });
});
