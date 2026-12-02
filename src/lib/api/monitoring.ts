/**
 * NetLodge — Monitoring signal classification (API-3 Workstream B1/B4).
 * ===========================================================================
 * A pure-function library that classifies operational events into STABLE
 * signal codes + severity, so log-based monitoring rules can be written
 * against stable strings rather than free-text messages. This is NOT an
 * alert-delivery integration — it produces the CLASSIFICATION that an
 * external monitor (Sentry/Datadog/log-based alert) would consume.
 *
 * Alert delivery is NOT CONFIGURED in this environment (see the alert matrix
 * in API_3_FINAL_CLOSURE_REPORT.md). This module makes the signals
 * OBSERVABLE via structured logs; making them ALERTABLE requires wiring an
 * external integration, which is separately gated.
 *
 * Design:
 *   - `classifySignal(event)` returns `{ signal, severity, category }` or
 *     `null` for events that are not operationally interesting.
 *   - Signals are stable kebab-case strings grouped by category:
 *       api.5xx, auth.failure_spike, proxy.session_validation_failure,
 *       cron.execution_failure, cron.missed_run, cron.overlap,
 *       webhook.signature_failure, webhook.processing_failure,
 *       webhook.retry_exhausted, payment.reconciliation_failure,
 *       worker.failure, worker.stuck_work, worker.retry_count,
 *       db.connectivity_failure, security_drift.check_failure,
 *       queue.backlog_growth, idempotency.conflict.
 *   - Expected 4xx business outcomes (validation, not-found, authz denial)
 *     are NOT classified as signals — they are normal traffic, not failures.
 *
 * Server-only (used by route/job logging). Pure functions, no I/O.
 */
import "server-only";

export type Severity = "info" | "warning" | "critical";
export type SignalCategory =
  | "api"
  | "auth"
  | "proxy"
  | "cron"
  | "webhook"
  | "payment"
  | "worker"
  | "db"
  | "security"
  | "queue"
  | "idempotency";

export interface MonitoringSignal {
  signal: string;
  severity: Severity;
  category: SignalCategory;
}

/** A stable event name emitted by a route/job (e.g. "risk-scan.scan_failed"). */
export function classifySignal(
  eventName: string,
  outcome?: string,
  status?: number,
): MonitoringSignal | null {
  // Webhook signature failures are a distinct attack indicator — check BEFORE
  // the generic "ignored" early-return, because invalid_signature is logged
  // with outcome "ignored" but is still operationally interesting.
  if (eventName === "webhook.invalid_signature" || eventName === "webhook.no_signature") {
    return { signal: "webhook.signature_failure", severity: "warning", category: "webhook" };
  }

  // Expected business outcomes are NOT operational signals.
  if (outcome === "ignored" || outcome === "not_applicable" || outcome === "duplicate" || outcome === "idle") {
    return null;
  }
  // 4xx (except 429) are expected client errors, not server failures.
  if (typeof status === "number" && status >= 400 && status < 500 && status !== 429) {
    return null;
  }

  // Worker failures (internal notification-worker) — check before the generic
  // cron branch so worker events classify as worker, not cron.
  const isWorker =
    eventName.includes("notification-worker") &&
    (eventName.includes("unhandled_error") || eventName.includes("claim_failed"));
  if (isWorker) {
    return { signal: "worker.failure", severity: "critical", category: "worker" };
  }

  // Webhook processing failures (non-signature).
  if (eventName.includes("webhook") && (eventName.includes("failed") || eventName.includes("error"))) {
    return { signal: "webhook.processing_failure", severity: "critical", category: "webhook" };
  }

  // Security-drift check failure.
  if (eventName.includes("rls_check_failed") || eventName.includes("rls_check_threw") || eventName.includes("security_drift")) {
    return { signal: "security_drift.check_failure", severity: "critical", category: "security" };
  }

  // Cron execution failures: any *_failed / *_error on a cron-context event.
  const isFailureName =
    eventName.includes("scan_failed") ||
    eventName.includes("query_failed") ||
    eventName.includes("claim_failed") ||
    eventName.includes("unhandled_error") ||
    eventName.includes("insert_failed") ||
    eventName.includes("scan_failed");
  const isCronContext =
    eventName.includes("reconciliation") ||
    eventName.includes("risk-scan") ||
    eventName.includes("retention") ||
    eventName.includes("config-activate") ||
    eventName.includes("process-") ||
    eventName.includes("saved-searches") ||
    eventName.startsWith("cron/");
  if (isFailureName && isCronContext) {
    return { signal: "cron.execution_failure", severity: "critical", category: "cron" };
  }

  // Blocked safety gates (e.g. PAYOUTS_ENABLED=true on commission cron).
  if (eventName.includes("blocked")) {
    return { signal: "cron.execution_failure", severity: "warning", category: "cron" };
  }

  // 5xx API responses.
  if (typeof status === "number" && status >= 500) {
    return { signal: "api.5xx", severity: "critical", category: "api" };
  }

  return null;
}

/**
 * Determine whether a cron run was "missed" relative to its schedule. A run
 * is missed when the gap since the last successful run exceeds
 * `scheduleIntervalSeconds * missThreshold` (default 1.5x). Used by an
 * external monitor; this function is the classification rule.
 */
export function isCronRunMissed(
  secondsSinceLastSuccess: number,
  scheduleIntervalSeconds: number,
  missThreshold = 1.5,
): boolean {
  return secondsSinceLastSuccess > scheduleIntervalSeconds * missThreshold;
}

/**
 * Classify worker stuck work: an outbox event whose lease expired without
 * completion. A small count is normal (transient); a growing count is a
 * signal.
 */
export function classifyWorkerStuckWork(
  stuckCount: number,
  threshold = 10,
): MonitoringSignal | null {
  if (stuckCount >= threshold) {
    return { signal: "worker.stuck_work", severity: "critical", category: "worker" };
  }
  return null;
}
