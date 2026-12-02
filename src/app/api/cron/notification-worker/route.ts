/**
 * GET /api/cron/notification-worker — Vercel Cron entry point for the
 * notification delivery worker.
 * ===========================================================================
 * Vercel Cron invokes this route on the schedule declared in `vercel.json`
 * (currently every 5 minutes). It is invoked as a GET request with the
 * `x-vercel-cron-auth: Bearer <CRON_SECRET>` header that Vercel injects
 * automatically when the CRON_SECRET environment variable is set in the
 * Vercel project. The endpoint:
 *
 *   1. Verifies the CRON_SECRET bearer token.
 *   2. Invokes the same worker logic as POST /api/internal/notification-worker
 *      (which itself requires WORKER_SECRET).
 *   3. Returns the processing summary as JSON.
 *
 * Security:
 *   • Never exposed to browsers — only Vercel's scheduling infrastructure
 *     can supply the CRON_SECRET (it is not present in client bundles).
 *   • The worker secret used internally for service_role DB access is
 *     loaded from process.env.SUPABASE_SECRET_KEY — never returned.
 *   • Errors are sanitized to exclude PII, payloads, and secrets.
 *
 * Configuration:
 *   • CRON_SECRET — required env var. Set in the Vercel project settings.
 *   • WORKER_BATCH_SIZE — optional, default 10, max 50.
 *
 * If CRON_SECRET is not configured, the endpoint responds 503 so monitoring
 * detects the misconfiguration rather than silently doing nothing.
 */
import { serviceClient } from "@/lib/api/service-client";
import { createJobLogger } from "@/lib/api/job-logger";
import { CORRELATION_ID_HEADER } from "@/lib/api/correlation";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 50;
const MAX_ATTEMPTS = 5;

function authenticateCron(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("x-vercel-cron-auth") || request.headers.get("authorization") || "";
  // Accept either "Bearer <token>" or the raw token.
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : header;
  if (!token) return false;
  if (token.length !== expected.length) return false;
  return token === expected;
}

export async function GET(request: Request) {
  if (!authenticateCron(request)) {
    if (!process.env.CRON_SECRET) {
      return NextResponse.json(
        { error: "CRON_SECRET not configured" },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // API-3 Workstream A2: one correlation id per cron-worker invocation.
  const logger = createJobLogger("cron/notification-worker", request.headers.get(CORRELATION_ID_HEADER));
  const startedAt = Date.now();

  const batchSize = clampBatchSize(process.env.WORKER_BATCH_SIZE);

  const svc = serviceClient();

  try {
    // Recover stalled events.
    await svc.rpc("recover_stalled_outbox_events");

    // Claim pending events.
    const { data: claimed, error: claimErr } = await svc.rpc("claim_outbox_events", {
      p_limit: batchSize,
      p_lease_seconds: 60,
    });

    if (claimErr) {
      // API-3 A3: log the full error server-side (safely serialized); return
      // only a stable code + correlation id to the caller (no raw message).
      logger.error("notification-worker.claim_failed", { err: claimErr });
      return NextResponse.json(
        { error: "Claim failed", correlationId: logger.correlationId },
        { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
      );
    }

    const events: ClaimedEvent[] = Array.isArray(claimed) ? claimed : claimed ? [claimed] : [];
    if (events.length === 0) {
      logger.info("notification-worker.idle", { outcome: "idle", claimed: 0, durationMs: Date.now() - startedAt });
      return NextResponse.json(
        { status: "idle", claimed: 0, delivered: 0, failed: 0, suppressed: 0, correlationId: logger.correlationId },
        { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
      );
    }

    let delivered = 0;
    let failed = 0;
    let suppressed = 0;

    for (const event of events) {
      const result = await processEvent(svc, event);
      if (result === "delivered") delivered++;
      else if (result === "failed") failed++;
      else if (result === "suppressed") suppressed++;
    }

    logger.info("notification-worker.processed", {
      outcome: "processed",
      claimed: events.length,
      delivered,
      failed,
      suppressed,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json(
      {
        status: "processed",
        claimed: events.length,
        delivered,
        failed,
        suppressed,
        correlationId: logger.correlationId,
      },
      { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  } catch (err) {
    logger.error("notification-worker.unhandled_error", { err });
    return NextResponse.json(
      { error: "Worker error", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }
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
    const { data: recipient, error: recipientErr } = await svc
      .from("profiles")
      .select("id")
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

    const { data: prefs } = await svc
      .from("notification_preferences")
      .select("email_enabled, sms_enabled, push_enabled, prefs")
      .eq("user_id", event.recipient_id)
      .maybeSingle();

    if (prefs && prefs.push_enabled === false) {
      await svc.rpc("complete_outbox_event", { p_event_id: event.id });
      return "suppressed";
    }

    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const title = typeof payload.title === "string" ? payload.title : "Notification";
    const body = typeof payload.message === "string"
      ? payload.message
      : typeof payload.body === "string"
        ? payload.body
        : "You have a new notification.";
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

    const { error: completeErr } = await svc.rpc("complete_outbox_event", {
      p_event_id: event.id,
    });
    if (completeErr) {
      await failEvent(svc, event.id, `Complete error: ${sanitizeError(completeErr)}`);
      return "failed";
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
    // Lease will expire; next worker invocation will recover.
  }
}

function sanitizeError(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string") {
      return msg
        // JWTs
        .replace(/(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g, "[redacted]")
        // Bearer tokens
        .replace(/(Bearer\s+)[^\s]+/gi, "$1[redacted]")
        // Postgres / database connection strings (user:pass@host)
        .replace(/(postgres(?:ql)?:\/\/[^\s:@/]+:)[^\s:@/]+(@[^\s/]+)/gi, "$1[redacted]$2")
        // Generic password=... / secret=... / api_key=... fragments
        .replace(/(password|passwd|secret|api_key|apikey|token)\s*=\s*[^\s;]+/gi, "$1=[redacted]")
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
