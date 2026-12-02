# API-3 Condition 2 — Alert Delivery Inspection & Integration Proposal

**Date:** 2026-12-02
**Status of alert delivery:** **NOT CONFIGURED** (verified — see §1)
**Scope:** Condition 2 of the API-3 final-acceptance remediation. This is a
*proposal* only. No code, credentials, paid services, or external accounts are
added without Chief Engineer approval.

---

## 1. Inspection result: is an alert destination already configured?

**No.** Verified by source + dependency + environment inspection:

| Check | Result |
|---|---|
| Observability SDK in `package.json` (Sentry/Datadog/OTel/prom-client/Bugsnag/Logflare/Axiom/BetterStack) | **None.** Only `@upstash/redis` (rate-limiter, not an alert sink). |
| Source code calling an alert API (`fetch`/`axios` → Slack/PagerDuty/Opsgenie/Teams/alert webhook) | **None.** |
| Alert env vars in `.env.local` (`SENTRY_DSN`, `DD_API_KEY`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `PAGERDUTY_INTEGRATION_KEY`, `SLACK_WEBHOOK_URL`, `ALERT_WEBHOOK_URL`, log-drain tokens) | **None present.** |
| `vercel.json` observability/log-drain config | **None.** |
| `src/app/error.tsx` | Contains only a *comment*: "In production this would log to Sentry / Datadog." No SDK call. Aspirational, not wired. |
| `classifySignal()` in `src/lib/api/monitoring.ts` | Exists and is unit-tested, but is **never wired to an alert destination**. It only classifies; it does not deliver. |

**Vercel log drains** are a project setting, not in the repo. Even if one
existed, a log drain *forwards* logs — it does not *alert* on them. The
absence cannot be proven from the repo alone, but no in-repo evidence of an
alert sink exists.

## 2. Which signals are emitted / detectable / delivered

| Signal (stable code) | Emitted? (structured log) | Detectable? (grep Vercel logs) | Delivered? (reaches operator automatically) |
|---|---|---|---|
| `cron.execution_failure` | ✓ (all 8 cron routes) | ✓ manually | ✗ |
| `cron.missed_run` | ✗ (no gap detector wired) | ✗ | ✗ |
| `webhook.signature_failure` | ✓ (`webhook.invalid_signature`) | ✓ manually | ✗ |
| `webhook.processing_failure` | ✓ (`webhook.insert_failed`) | ✓ manually | ✗ |
| `worker.failure` | ✓ (`notification-worker.unhandled_error`) | ✓ manually | ✗ |
| `worker.stuck_work` | ✗ (classifier exists; no counter wired) | ✗ | ✗ |
| `security_drift.check_failure` | ✓ (`security-drift` 500 `check_failed`) | ✓ manually | ✗ |
| `api.5xx` | ✓ (`withErrorHandling` `internal_error`) | ✓ manually | ✗ |
| `payment.reconciliation_failure` | ✓ (`reconciliation_query_failed`) | ✓ manually | ✗ |

**Conclusion:** signals are emitted to stdout and *could* be detected by a
human grepping Vercel logs, but **no signal is delivered as an alert**, and
**no failure in the (non-existent) alert mechanism is visible**. A critical
webhook/reconciliation/cron/worker failure does NOT reach an accountable
operator automatically. An operator would only learn of it by happenstance
or a user report.

## 3. Implementation-ready alert integration proposal

The proposal reuses the **existing structured-log emission** (no new SDK in
the hot path) and adds a **single, cheap, credential-free-optional** delivery
layer. Two tiers, smallest-first:

### Tier 1 (smallest, no paid service) — Vercel Log Drain → free log aggregator with alert rules

- **What:** configure a Vercel project Log Drain (Vercel dashboard or
  `vercel.json`/CLI) forwarding `pino` JSON to a free-tier log aggregator
  that supports log-based alerts (e.g. Axiom free tier, Better Stack free
  tier, or Logflare). No code change required — the structured logs already
  carry the stable signal codes.
- **Alert rules** (defined against the JSON `msg`/`signal` field):
  - `signal = "cron.execution_failure"` → page (critical)
  - `signal = "webhook.signature_failure"` count > 10/min → page (warning spike)
  - `signal = "webhook.processing_failure"` → page (critical)
  - `signal = "worker.failure"` → page (critical)
  - `signal = "security_drift.check_failure"` → page (critical)
  - `signal = "api.5xx"` rate > 1% over 5 min → page (critical)
  - no `cron.*.completed` log for a daily cron in 36h → page (`cron.missed_run`)
- **Delivery:** the aggregator routes pages to an on-call channel (Slack
  webhook / email / PagerDuty free tier). Requires ONE webhook URL or
  integration — a single secret.
- **Cost:** free tier sufficient for this traffic volume.
- **Approvals needed:** Chief Engineer approval of (a) the aggregator
  account, (b) the single webhook secret, (c) the Vercel log-drain config.

### Tier 2 (optional, stronger) — in-process Sentry SDK

- **What:** add `@sentry/nextjs` (free tier), init in `next.config.ts` +
  `instrumentation.ts`, capture the classified signals as Sentry events with
  the `correlationId` as a tag. Replaces the comment in `error.tsx`.
- **Why Tier 2:** Sentry gives stack traces, grouping, and on-call schedules
  out of the box. But it is a paid service above the free tier and adds a
  runtime dependency. Tier 1 is preferred unless grouping/tracebacks are
  required.
- **Approvals needed:** Chief Engineer approval of the Sentry account + DSN.

### Recommended path

**Tier 1 first.** It requires zero code changes (logs are already structured),
one secret, and one Vercel config change. It makes every emitted signal
alertable. Tier 2 is a follow-up if traceback grouping is later required.

## 4. Required configuration (Tier 1)

```
# Vercel project setting (dashboard or CLI) — NOT committed to repo:
vercel log-drains add --type axiom --project netlodge
# (or better-stack / logflare; chosen by Chief Engineer)

# .env.local / Vercel env (the ONLY secret needed):
ALERT_WEBHOOK_URL=https://hooks.slack.com/services/...   # or PagerDuty events API v2 URL
```

No code change is required for Tier 1. The alert rules live in the aggregator
dashboard, not in the repo.

## 5. Acceptance tests (to run once Tier 1 is configured)

These are the tests that *would* prove alert delivery works. They cannot be
run now (no destination); they are the gate for closing Condition 2.

1. **Signal reaches aggregator:** trigger a synthetic `cron.execution_failure`
   (e.g. a cron route with a mocked RPC error in a preview deploy) → the
   aggregator receives a JSON log line with `signal: "cron.execution_failure"`
   within 30s.
2. **Alert fires:** the aggregator's rule matches → an alert is delivered to
   the on-call channel within 60s.
3. **Alert carries correlationId:** the delivered alert body includes the
   `correlationId` so an operator can link it to the full log trace.
4. **Missed-run detection:** disable a daily cron for >36h in preview → a
   `cron.missed_run` alert fires.
5. **Failure of the alert mechanism is visible:** if the log drain stops
   forwarding, the aggregator's "no data received in 1h" heartbeat alert
   fires (this is an aggregator-side feature; must be enabled).
6. **No secret leak:** the alert payload contains no credentials, PII, or raw
   DB messages (the redaction layer already guarantees this; the test
   re-confirms at the delivery boundary).

## 6. What this proposal does NOT do

- Does not add any code, dependency, credential, or external account.
- Does not claim monitoring is live.
- Does not weaken the existing redaction or logging.
- Does not begin Tier 2 without separate approval.

## 7. Condition 2 verdict

**CONDITIONAL.** Signals are emitted and classified (PASS for the emission +
classification layer). Alert **delivery is NOT CONFIGURED** — no alert
destination exists, and the proposal above requires Chief Engineer approval of
a single free-tier aggregator account + one webhook secret before it can be
wired. Until then, critical failures do not automatically reach an operator.

*End of Condition 2 proposal.*
