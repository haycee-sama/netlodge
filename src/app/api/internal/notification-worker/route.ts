/**
 * POST /api/internal/notification-worker — notification delivery worker.
 * ===========================================================================
 * Phase 9.1 §5. Claims pending outbox events, delivers them through the
 * in-app notifications table, and records success/failure.
 *
 * Authentication: protected by a server-side secret (dedicated WORKER_SECRET env var.
 * The Supabase service credential is never accepted as an HTTP secret). The secret is
 * NEVER exposed to browsers; the worker is invoked only by a scheduled
 * function (Vercel Cron) or an internal operator.
 *
 * Worker behavior:
 *   1. Calls recover_stalled_outbox_events() — returns any 'processing' rows
 *      whose lease has expired back to 'pending', so a crashed worker does
 *      not strand events.
 *   2. Calls claim_outbox_events(p_limit, p_lease_seconds) — atomically
 *      claims a bounded batch (FOR UPDATE SKIP LOCKED inside the RPC). Two
 *      concurrent workers cannot claim the same event.
 *   3. For each claimed event:
 *        a. Resolve recipient profile. Missing recipient → fail_outbox_event
 *           with a clear error message.
 *        b. Load notification_preferences. If push_enabled (in-app) is
 *           explicitly false, skip the in-app insert but mark the event as
 *           delivered (preference-based suppression is not a delivery failure).
 *           Email/SMS channels are not yet integrated — see
 *           docs/notification-delivery-operations.md.
 *        c. Insert a notifications row using the correct schema columns
 *           (user_id, type, title, body, data). The payload.message becomes
 *           the notification body; the full payload is preserved in data.
 *        d. complete_outbox_event on success; fail_outbox_event on error.
 *
 * Reliability:
 *   • Bounded batch: p_limit=10 per invocation (configurable via
 *     WORKER_BATCH_SIZE env var, max 50).
 *   • Lease: 60s. If delivery exceeds the lease, the next worker run will
 *     recover the event and redeliver. For in-app delivery, 60s is ample.
 *   • Retry: fail_outbox_event applies exponential backoff (2^attempts sec)
 *     and caps attempts at 5. After max attempts, the event is permanently
 *     'failed' (no infinite retry loop).
 *   • Duplicate delivery risk: in-app insert + complete_outbox_event are
 *     separate calls. If insert succeeds and complete fails (network blip),
 *     the next retry will insert a duplicate notification. This is
 *     documented as a known trade-off (see ops doc). For in-app delivery,
 *     duplicate notifications are visible but not harmful. When email/SMS
 *     are added, the per-channel deduplication key (outbox event id) will
 *     be used to prevent duplicate sends.
 *   • Provider timeout: in-app delivery has no external provider; Postgres
 *     itself is the "provider." A query timeout surfaces as an exception
 *     and is handled by fail_outbox_event with backoff. No blind retry.
 *
 * Logging: errors are returned in the response body but never include
 * recipient PII, secret values, or full payloads. The outbox error_message
 * column captures the failure reason for ops review.
 */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateWorkerRequest } from "@/lib/api/worker-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
// Worker route is long-running; allow up to the platform default (60s on
// Vercel serverless). Do not set a maxDuration that exceeds platform limits.
export const maxDuration = 60;

const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 50;
const DEFAULT_LEASE_SECONDS = 60;
const MAX_ATTEMPTS = 5;

export async function POST(request: Request) {
  if (!authenticateWorkerRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const batchSize = clampBatchSize(process.env.WORKER_BATCH_SIZE);
  const leaseSeconds = DEFAULT_LEASE_SECONDS;

  const svc = serviceClient();

  try {
    // Step 1: Recover stalled events (lease expired).
    const { error: recoverErr } = await svc.rpc("recover_stalled_outbox_events");
    if (recoverErr) {
      return NextResponse.json({ error: "Recovery failed" }, { status: 500 });
    }

    // Step 2: Claim pending events.
    const { data: claimed, error: claimErr } = await svc.rpc("claim_outbox_events", {
      p_limit: batchSize,
      p_lease_seconds: leaseSeconds,
    });

    if (claimErr) {
      return NextResponse.json(
        { error: "Claim failed", detail: sanitizeError(claimErr) },
        { status: 500 },
      );
    }

    const events: ClaimedEvent[] = Array.isArray(claimed) ? claimed : claimed ? [claimed] : [];
    if (events.length === 0) {
      return NextResponse.json({ status: "idle", claimed: 0, delivered: 0, failed: 0, suppressed: 0 });
    }

    let delivered = 0;
    let failed = 0;
    let suppressed = 0;

    // Step 3: Process each event.
    for (const event of events) {
      const result = await processEvent(svc, event);
      if (result === "delivered") delivered++;
      else if (result === "failed") failed++;
      else if (result === "suppressed") suppressed++;
    }

    return NextResponse.json({
      status: "processed",
      claimed: events.length,
      delivered,
      failed,
      suppressed,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Worker error", detail: sanitizeError(err) },
      { status: 500 },
    );
  }
}

/**
 * GET — health check for monitoring. Authenticated by the same worker secret
 * (Phase 9.1 DEFECT-4 fix). Returns only aggregate queue counts — never
 * recipient identifiers, payloads, or secrets.
 */
export async function GET(request: Request) {
  if (!authenticateWorkerRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const svc = serviceClient();
  const [pendingResult, processingResult, deliveredResult] = await Promise.all([
    svc.from("notification_outbox")
      .select("id", { count: "exact", head: true })
      .in("status", ["pending", "failed"]),
    svc.from("notification_outbox")
      .select("id", { count: "exact", head: true })
      .eq("status", "processing"),
    svc.from("notification_outbox")
      .select("id", { count: "exact", head: true })
      .eq("status", "delivered"),
  ]);

  if (pendingResult.error || processingResult.error || deliveredResult.error) {
    return NextResponse.json({ error: "Could not read notification queue health" }, { status: 500 });
  }

  return NextResponse.json({
    pending: pendingResult.count ?? 0,
    processing: processingResult.count ?? 0,
    delivered: deliveredResult.count ?? 0,
  });
}

interface ClaimedEvent {
  id: string;
  event_type: string;
  resource_type: string;
  resource_id: string;
  recipient_id: string;
  payload: unknown;
  attempt_count: number;
}

type ProcessResult = "delivered" | "failed" | "suppressed";

async function processEvent(svc: ReturnType<typeof serviceClient>, event: ClaimedEvent): Promise<ProcessResult> {
  try {
    // Resolve recipient profile — fetch email for potential email delivery.
    const { data: recipient, error: recipientErr } = await svc
      .from("profiles")
      .select("id, email")
      .eq("id", event.recipient_id)
      .maybeSingle();

    if (recipientErr) {
      await failEvent(svc, event.id, `Recipient lookup error: ${sanitizeError(recipientErr)}`);
      return "failed";
    }
    if (!recipient) {
      await failEvent(svc, event.id, "Recipient not found");
      return "failed";
    }

    // Load notification preferences.
    const { data: prefs, error: prefsErr } = await svc
      .from("notification_preferences")
      .select("email_enabled, sms_enabled, push_enabled, prefs")
      .eq("user_id", event.recipient_id)
      .maybeSingle();

    if (prefsErr) {
      await failEvent(svc, event.id, `Notification preference lookup error: ${sanitizeError(prefsErr)}`);
      return "failed";
    }

    // push_enabled is the in-app / push equivalent in the current schema.
    // If a user has explicitly disabled push, suppress the in-app insert but
    // mark the event as delivered (suppression is not a failure).
    // prefs?.push_enabled === null/undefined means "default on" (no
    // preference set yet) — we deliver.
    if (prefs && prefs.push_enabled === false) {
      const { error: suppressCompleteErr } = await svc.rpc("complete_outbox_event", {
        p_event_id: event.id,
      });
      if (suppressCompleteErr) {
        await failEvent(svc, event.id, `Suppression completion error: ${sanitizeError(suppressCompleteErr)}`);
        return "failed";
      }
      return "suppressed";
    }

    // Insert the in-app notification. CRITICAL: use the correct column names
    // from the `notifications` table schema (id, user_id, type, title, body,
    // data, read_at, created_at). The previous implementation used
    // `message` and `metadata`, which do not exist on this table — every
    // delivery failed. (Phase 9.1 DEFECT-1 fix.)
    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const title = typeof payload.title === "string" ? payload.title : "Notification";
    const body = typeof payload.message === "string"
      ? payload.message
      : typeof payload.body === "string"
        ? payload.body
        : "You have a new notification.";
    // Strip potentially-sensitive fields from the persisted data. We keep
    // the resource identifiers and the title/message but never persist any
    // other provider-specific fields that might exist in the payload.
    const safeData: Record<string, unknown> = {
      outbox_event_id: event.id,
      resource_type: event.resource_type,
      resource_id: event.resource_id,
      title,
    };

    const { error: insertErr } = await svc.from("notifications").insert({
      user_id: event.recipient_id,
      type: event.event_type,
      title,
      body,
      data: safeData as Record<string, unknown> as never,
    });

    if (insertErr) {
      await failEvent(svc, event.id, `Notification insert error: ${sanitizeError(insertErr)}`);
      return "failed";
    }

    // Mark as delivered.
    const { error: completeErr } = await svc.rpc("complete_outbox_event", {
      p_event_id: event.id,
    });
    if (completeErr) {
      await failEvent(svc, event.id, `Complete error: ${sanitizeError(completeErr)}`);
      return "failed";
    }

    // Email delivery (Tier 3): send via Resend if email_enabled and
    // RESEND_API_KEY is configured. Email failure does NOT fail the
    // outbox event — in-app was already delivered successfully.
    if (prefs?.email_enabled !== false && recipient?.email && process.env.RESEND_API_KEY) {
      try {
        const { Resend } = await import("resend");
        const resend = new Resend(process.env.RESEND_API_KEY);
        await resend.emails.send({
          from: "NetLodge <notifications@netlodge.ng>",
          to: recipient.email,
          subject: title.slice(0, 200).replace(/[\\r\\n]/g, " "),
          html: `<p>${escapeHtml(body.slice(0, 10000))}</p><hr><p style="color:#999;font-size:12px">This is an automated notification from NetLodge.</p>`,
        });
      } catch (emailErr) {
        // Log but don't fail — in-app delivery already succeeded.
        console.error(`[worker] Email delivery failed for event ${event.id}: ${sanitizeError(emailErr)}`);
      }
    }

    return "delivered";
  } catch (err) {
    await failEvent(svc, event.id, `Worker exception: ${sanitizeError(err)}`);
    return "failed";
  }
}

async function failEvent(svc: ReturnType<typeof serviceClient>, eventId: string, message: string): Promise<void> {
  try {
    await svc.rpc("fail_outbox_event", {
      p_event_id: eventId,
      p_error_message: message,
      p_max_attempts: MAX_ATTEMPTS,
    });
  } catch {
    // Swallow — fail_outbox_event itself failed (DB issue). The lease will
    // expire and the event will be retried by the next worker invocation
    // via recover_stalled_outbox_events.
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function sanitizeError(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string") {
      // Strip anything that looks like a JWT or secret.
      return msg.replace(/(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g, "[redacted]")
                .replace(/(Bearer\s+)[^\s]+/gi, "$1[redacted]")
                .slice(0, 500);
    }
  }
  return "Unknown error";
}

function clampBatchSize(raw: string | undefined): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_BATCH_SIZE;
  return Math.min(MAX_BATCH_SIZE, Math.max(1, Math.floor(n)));
}
