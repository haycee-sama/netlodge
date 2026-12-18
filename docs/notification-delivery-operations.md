# NetLodge Notification Delivery Operations

**Phase:** 6 — Notifications and Communications  
**Environment:** TEST first; Production remains gated  
**Worker implementation:** `src/lib/notifications/worker.ts`  
**Providers:** Mailjet (email default), 9bits (SMS trial-gated), with Resend and Termii as optional fallbacks

## 1. Architecture

Domain writes enqueue durable rows in `notification_outbox`. The worker claims them with `FOR UPDATE SKIP LOCKED` leases, validates the recipient against the referenced resource and current role/assignment, creates the in-app inbox item, and creates one channel-delivery record per channel in `notification_delivery_logs`.

The worker then claims due channel records and sends eligible email/SMS through the provider adapters in `src/lib/notifications/providers.ts`.

- `POST /api/internal/notification-worker`: operator/test trigger; requires the dedicated `WORKER_SECRET` in `x-worker-secret`.
- `GET /api/internal/notification-worker`: sanitized queue/provider configuration metrics; same worker authentication.
- `GET /api/cron/notification-worker`: scheduled entry point; requires `CRON_SECRET`. It returns HTTP 503 when the current batch has terminal outbox/channel failures so the scheduler records a failed run; retryable deliveries remain visible in queue metrics.
- `runNotificationWorker()`: shared implementation used by both routes.

The worker uses the service client only on the server. Neither service credentials nor worker secrets may be exposed to the browser or committed to Git.

## 2. Idempotency and retry behavior

### In-app

- `notifications_outbox_event_id_uidx` uniquely constrains the recipient and `data.outbox_event_id` pair.
- A worker retry after an inbox insert but before outbox completion will not create a second visible inbox row.
- `notification_delivery_logs_event_channel_key` uniquely constrains `(outbox_event_id, channel)`.

### Email — Mailjet (default) and Resend (optional fallback)

- Mailjet is the default; Resend remains selectable with `EMAIL_PROVIDER=resend`.
- Mailjet requires API key, secret key and an individually validated sender address. Custom domain validation is not required for an individual sender, though free-mail sender addresses can have poorer deliverability.
- Mailjet has no documented idempotency key in this adapter. HTTP 429 is retryable; server/transport/ambiguous outcomes are marked unknown and never automatically resent.
- Resend retains its event idempotency key and signed callbacks. A `sent` status means provider acceptance, not inbox delivery.

### SMS — 9bits (optional trial) and Termii (optional fallback)

- 9bits is the default adapter but hard-disabled unless `NINEBITS_SMS_ENABLED=true`, preventing accidental spend after trial credit expires. Select Termii with `SMS_PROVIDER=termii`.
- 9bits requires a token and approved sender ID. Requests use a stable event-based `Idempotency-Key`; network retries cannot duplicate a logical send.
- A 9bits `reference_id` means accepted/queued, not handset-delivered. Final delivered/failed/expired receipts are asynchronous.
- 9bits does not currently sign webhooks. Configure HTTP Basic credentials in its dashboard; the HTTPS receiver checks them in constant time. Do not use receipts for financial actions.
- Termii retains its existing no-blind-retry behavior for uncertain outcomes.
- SMS remains explicit opt-in, verified Nigerian number and critical-event only.

### Outbox and delivery leases

- Outbox event claiming and delivery claiming use database leases and `SKIP LOCKED`.
- Expired SMS processing leases become an unknown provider outcome and are not automatically resent.
- Other expired delivery leases can be retried within the five-attempt limit.
- Outbox processing failures use the database `fail_outbox_event` retry policy. Channel delivery is tracked separately; outbox completion means channel records were durably initialized, not that every external provider has accepted delivery.

## 3. Recipient privacy and authorization

Before creating or sending a channel delivery, the worker checks the recipient profile/account state and validates the referenced resource.

Implemented scope checks include bookings, payment attempts, properties, conversations, inspections, team tasks, maintenance requests, tenant complaints, reviews, refunds, payout requests, support tickets, verification cases, risk flags, platform configuration, and explicitly server-selected generic notifications.

- Student notifications are tied to the student's own booking/payment/refund/review/verification records.
- Landlord notifications are limited to owned properties and related records; co-owners are included where the event producer targets all current property owners.
- Agent notifications require the active property assignment and the relevant delegated permission where applicable.
- Support notifications require the relevant support permission and assignment/queue condition.
- Verification notifications require applicant ownership or current case assignment.
- Risk and platform-configuration notifications require the corresponding administrative permission.
- Unknown resource types fail closed. Adding a new resource type requires a specific authorization rule and regression test.
- Inactive accounts are suppressed except for security alerts.
- Payloads and provider error responses must not expose secrets or unrelated personal data.

## 4. Provider configuration

Set these values only in the TEST/Preview environment initially:

| Variable | Purpose |
|---|---|
| `EMAIL_PROVIDER` | `mailjet` (default) or `resend` |
| `MAILJET_API_KEY` / `MAILJET_SECRET_KEY` | Mailjet Send API credentials |
| `MAILJET_FROM_EMAIL` | Individually validated Mailjet sender address; custom domain is optional for sender validation |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Optional Resend fallback |
| `RESEND_WEBHOOK_SECRET` | Resend Svix signing secret when Resend is selected |
| `SMS_PROVIDER` | `9bits` (default) or `termii` |
| `NINEBITS_SMS_ENABLED` | Must explicitly be `true` before 9bits SMS sends are allowed; default `false` |
| `NINEBITS_TOKEN` / `NINEBITS_SMS_SENDER_ID` | 9bits API token and approved sender ID |
| `NINEBITS_WEBHOOK_USERNAME` / `NINEBITS_WEBHOOK_PASSWORD` | HTTP Basic credentials configured for 9bits delivery callback |
| `TERMII_API_KEY` / `TERMII_SENDER_ID` | Optional Termii fallback |
| `TERMII_WEBHOOK_SECRET` | Optional Termii callback HMAC secret; defaults to the Termii API key |
| `WORKER_SECRET` | Dedicated secret for the internal POST/GET worker route |
| `CRON_SECRET` | Bearer secret for the Vercel cron route |
| `WORKER_BATCH_SIZE` | Optional batch size, bounded to 1–50; default 20 |

Never use `SUPABASE_SECRET_KEY` as the worker HTTP secret. Never paste provider credentials into chat, GitHub issues, source files, or logs.

Email links use `getSiteUrl()`, which resolves the configured NetLodge canonical site URL and its known safe fallback.

## 5. Provider delivery receipts

- Register Resend webhook endpoint `POST /api/webhooks/notifications?provider=resend` for `email.delivered`, `email.bounced`, `email.complained`, `email.failed` and `email.suppressed`. The endpoint verifies Svix headers against the raw request body using `RESEND_WEBHOOK_SECRET`.
- Register Termii's delivery-report webhook at `POST /api/webhooks/notifications?provider=termii`. The endpoint verifies `X-Termii-Signature` as HMAC-SHA512 over the raw body, using `TERMII_WEBHOOK_SECRET` or `TERMII_API_KEY`.
- Register the 9bits SMS callback at `POST /api/webhooks/notifications?provider=9bits`; configure the same HTTP Basic username/password in the 9bits dashboard and TEST environment. The endpoint correlates by `reference_id`; `delivered` updates to delivered and `failed`/`expired` update to failed. 9bits does not currently sign callback payloads.
- Mailjet currently records API acceptance and message ID; no Mailjet delivery callback is configured in this adapter. Do not interpret a `sent` record as confirmed inbox delivery.
- Provider callbacks are deduplicated by provider event ID (Resend Svix ID; Termii SHA-256 of the exact callback body). The database function correlates the provider message ID to one delivery record and only accepts final delivered/failed states.
- A callback that arrives before the send response is durably correlated receives HTTP 503 so the provider retries; duplicate callbacks reattempt correlation safely. Callback payload contents, email addresses, phone numbers and SMS bodies are not persisted in the event ledger.
- `delivered` means Resend reports delivery to the recipient mail server or Termii reports handset delivery. It does not prove the recipient opened or read the message.

## 6. Scheduling constraint

The current `vercel.json` notification worker schedule is `0 9 * * *` (09:00 UTC daily). The repository's current Vercel Hobby plan cannot provide a five-minute cron schedule; older documentation claiming `*/5 * * * *` is stale.

A daily schedule is not suitable for timely booking, payment, verification or support notifications. The repository already contains `.github/workflows/cron-notification-worker.yml`, scheduled every five minutes, and `docs/external-cron-guide.md` documents cron-job.org and QStash alternatives.

The GitHub Actions schedule runs only after that workflow exists on the repository's default branch. Before enabling it for acceptance:
1. Set repository variable `VERCEL_PREVIEW_URL` to the current exact-head TEST Preview URL (not the Production domain).
2. Set repository secret `CRON_SECRET` and the matching Vercel Preview `CRON_SECRET` to the same high-entropy value.
3. Confirm the preview deployment uses the TEST Supabase project and TEST provider credentials only.
4. Review GitHub Actions included-minute limits before leaving a five-minute schedule enabled for a private repository; a free external scheduler may be preferable if minute usage would exceed the included allowance.

Do not silently represent the daily Hobby Vercel Cron schedule as near-real-time delivery. Every scheduler must call only the intended TEST environment and keep its bearer secret in a secret store.



## 7. Template rendering

The worker renders active database templates for the supported lifecycle codes on both in-app and email channels: booking created/cancelled, payment confirmed/failed, and verification approved/rejected. The corresponding event copy is self-contained because the durable outbox stores a bounded title, message, category and href rather than booking/payment identifiers, amounts or display-name fields. Templates must not assume values that the event producer does not provide.

Legacy event aliases map only to their matching lifecycle template. Placeholder values are drawn from the trusted outbox payload and its metadata; unresolved placeholders become empty strings, and subject/body output is bounded before delivery. Email body text is HTML-escaped and newline-normalized before rendering. Message notifications use generic copy and never interpolate private conversation content. SMS remains concise event/payload text rather than template-driven.

## 8. Remaining template coverage

The existing template catalogue includes account welcome/security/email verification, booking, payment, verification, message, review, and support-ticket templates. The worker maps only event types whose producer contract and recipient scope have been verified. Other catalogue entries are not claimed as delivered through template rendering until their event contracts and placeholder sources are implemented and tested.

Localization is outside the Phase 6 release scope and is not a completion gate.

## 9. Notification inbox and preferences

The database contains `notifications` and per-user `notification_preferences`. Preferences currently include email, SMS and push toggles plus explicit SMS consent timestamp.

- Role-neutral `GET /api/v1/notifications` derives the profile ID from the authenticated session, applies rate limiting, and returns only that profile's paginated inbox and unread count.
- `POST /api/v1/notifications/[id]/read` and `POST /api/v1/notifications/read-all` are self-scoped and rate-limited.
- Student also retains the permission-gated student inbox endpoint.
- Student, Landlord, Agent and administrative inbox pages now use authenticated inbox APIs rather than relying on client-supplied user IDs.
- The shared notification bell and Realtime filter must use `profiles.id`, because `notifications.user_id` references the profile, not `auth.users.id`.
- Role-neutral `GET/PATCH /api/v1/notification-preferences` is available to any active authenticated account and derives the recipient from the session. Student retains its compatible student endpoint.
- Student, Landlord, Agent and administrative settings now expose email/SMS preferences; the shared API is self-scoped.
- SMS preference changes record `sms_consent_at`; the worker additionally requires a verified Nigerian phone.
- `push_enabled` remains in the schema for future use, but the worker has no web-push channel implementation. Its UI toggle is disabled and clearly marked unavailable; do not count browser push as delivered.

SMS opt-in must be explicit and auditable. Disabling email/SMS must not disable essential in-app security or booking records.

## 10. Current TEST snapshot (read-only audit)

At the start of Phase 6, TEST contained:
- 2 in-app notification rows.
- 2 outbox events (1 delivered, 1 pending).
- 3 preference rows.
- 21 notification templates.
- No provider-backed delivery evidence was established by this database snapshot.

The counts are a point-in-time TEST observation, not production metrics or proof of actual provider delivery.

## 11. Phase 6 verification gates

- [ ] Exact-head TypeScript, lint, static API security audit, unit tests and production build pass.
- [ ] Provider adapter tests cover success, missing credentials, permanent rejection, rate limiting, transport failures and uncertain Termii outcomes.
- [ ] Worker tests cover leases, retry limits, duplicate outbox delivery, channel preferences and recipient-scope denial.
- [ ] Event inventory maps booking, payment, refund, payout, verification, support, risk, operations, agent, maintenance, inspection, complaint, review and security events to the correct recipients.
- [ ] Role inbox/preferences APIs are available and self-scoped for Student, Landlord, Agent and administrative roles.
- [ ] Resend TEST delivery is received and its provider message ID/status is recorded; register the signed Resend webhook and verify delivery/bounce callback updates.
- [ ] Termii TEST SMS is received only after explicit opt-in and verified phone consent; sender ID is approved; register the authenticated Termii callback and verify handset delivery-status updates.
- [ ] Duplicate-event, retry and uncertain-SMS outcomes are verified without duplicate external sends.
- [ ] Scheduling is proven at the approved delivery frequency.
- [ ] Delivery failure monitoring and operator recovery runbook are verified.
- [ ] Event-to-template mappings, safe HTML rendering, and placeholder contracts are covered by tests.

No live provider credentials, Production notifications, Production database changes or real-money actions are authorized by this Phase 6 work.


## Zero-recurring-cost provider setup

- Email default: Mailjet. Validate an individual sender address in the Mailjet account; no custom domain is required for this sender-validation path. Domain authentication is recommended for deliverability.
- SMS default: 9bits adapter, but `NINEBITS_SMS_ENABLED=false` is the safe default. Enable only after checking the account's free trial credit, approved sender ID and current pricing; disable when the trial balance is exhausted.
- Provider credentials must be entered in Preview/TEST secret stores, never in source control. In-app notifications remain available when an external provider is unconfigured or disabled.
- A Mailjet ambiguous timeout/server outcome is not automatically resent because the adapter does not assume idempotency. 9bits retries use the documented idempotency header.
- 9bits webhook URL: `/api/webhooks/notifications?provider=9bits`; configure HTTP Basic credentials at the provider and matching Preview secrets. 9bits callbacks are not cryptographically signed.


## Zero-recurring-cost provider activation checklist

- [ ] Create/use a Mailjet account on its free plan; validate the individual sender address in the provider dashboard.
- [ ] Add `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, and `MAILJET_FROM_EMAIL` directly to Vercel Preview (never to source control or chat).
- [ ] Confirm the account's free-plan limits and disable/avoid any paid upgrade or paid overage arrangement.
- [ ] Create/use a 9bits account and confirm whether free trial credit is available; register and obtain approval for the SMS sender ID.
- [ ] Add `NINEBITS_TOKEN`, `NINEBITS_SMS_SENDER_ID`, `NINEBITS_WEBHOOK_USERNAME`, and `NINEBITS_WEBHOOK_PASSWORD` directly to Vercel Preview. Keep `NINEBITS_SMS_ENABLED=false` until the owner approves a controlled TEST send.
- [ ] Configure the 9bits dashboard callback URL to `https://<TEST-preview-host>/api/webhooks/notifications?provider=9bits` with the same HTTP Basic credentials.
- [ ] After owner approval, enable 9bits only for the TEST environment, send to an opted-in owner-controlled test number, and verify the final delivery receipt. Disable SMS when trial credit is exhausted.
- [ ] Keep Production provider variables and sends untouched until release approval.
