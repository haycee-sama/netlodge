/**
 * NetLodge — Background-job logging helper (API-3 Workstream A2).
 * ===========================================================================
 * A single entry point for structured logging on cron, webhook, and internal-
 * worker routes. These routes do NOT go through `apiHandler` (they have their
 * own auth: CRON_SECRET / HMAC / WORKER_SECRET), so they previously had no
 * structured logging and no correlation id.
 *
 * `createJobLogger` generates ONE correlation id per invocation (cron run,
 * webhook delivery, worker batch), bound into every log line, and returns it
 * so the route can echo it in the JSON response. The id is also accepted from
 * a caller when one already exists (e.g. the webhook could derive one from
 * the Paystack event id — but by default a fresh server UUID is generated).
 *
 * Stable event names + fields (per directive A2):
 *   - cron:  { job, correlationId, outcome, durationMs, ...counts }
 *   - webhook: { provider, eventType, reference, correlationId, outcome, duplicate }
 *   - worker:  { job, correlationId, claimed, delivered, failed, suppressed, durationMs }
 *
 * Severity policy (mirrors `withErrorHandling`):
 *   - Expected outcomes (idle queue, duplicate webhook, scanned-with-no-work)
 *     → `info`.
 *   - Unexpected failures (RPC error, DB unreachable, signature failure that
 *     indicates a real attack) → `error`.
 *   - Debug-level per-item tracing → `debug` (dev only; not emitted in prod).
 *
 * Redaction: uses the shared root logger, so the same REDACT_PATHS +
 * serializeErr defense-in-depth applies. No secret/PII/raw-DB-message can
 * reach the log sink from a background job.
 *
 * Server-only. Never imported from a client bundle.
 */
import "server-only";
import { createRequestLogger, type Logger, type LogBindings } from "@/lib/api/logger";
import { resolveCorrelationId } from "@/lib/api/correlation";

export interface JobLogger extends Logger {
  /** The correlation id bound to this job invocation. */
  readonly correlationId: string;
}

/**
 * Create a job-scoped logger. Generates a fresh correlation id (or accepts a
 * caller-supplied validated one) and binds `{ job, correlationId }` onto
 * every log line.
 *
 * @param job     Stable job name, e.g. "cron/reconciliation", "webhook/paystack",
 *                "internal/notification-worker".
 * @param incoming Optional client/external id (validated; replaced if invalid).
 */
export function createJobLogger(job: string, incoming?: unknown): JobLogger {
  const correlationId = resolveCorrelationId(incoming);
  const logger = createRequestLogger({ job, correlationId });
  // Re-expose correlationId on the wrapper for the route to echo in its JSON.
  return Object.assign(logger, { correlationId });
}

/**
 * Time a job block and emit a stable `job.completed` / `job.failed` log line
 * with the duration + outcome. Returns the result of `fn` (or lets the error
 * propagate after logging, so the caller can map it to its own HTTP response).
 *
 * `counts` are merged into the log data (e.g. { claimed, delivered, failed }).
 */
export async function withJobTiming<T>(
  logger: JobLogger,
  operation: string,
  fn: () => Promise<T>,
  counts?: LogBindings,
): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await fn();
    logger.info(`${operation}.completed`, {
      operation,
      outcome: "completed",
      durationMs: Date.now() - startedAt,
      ...(counts ?? {}),
    });
    return result;
  } catch (err) {
    logger.error(`${operation}.failed`, {
      operation,
      outcome: "failed",
      durationMs: Date.now() - startedAt,
      err,
      ...(counts ?? {}),
    });
    throw err;
  }
}
