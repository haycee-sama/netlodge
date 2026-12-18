# NetLodge Notification Delivery Operations

**Phase:** 6 — Notifications and Communications  
**Environment:** TEST first; Production remains gated  
**Worker implementation:** `src/lib/notifications/worker.ts`  
**Providers:** Resend (email), Termii (SMS)

## 1. Architecture

Domain writes enqueue durable rows in `notification_outbox`. The worker claims them with `FOR UPDATE SKIP LOCKED` leases, validates the recipient against the referenced resource and current role/assignment, creates the in-app inbox item, and creates one channel-delivery record per channel in `notification_delivery_logs`.

The worker then claims due channel records and sends eligible email/SMS through the provider adapters in `src/lib/notifications/providers.ts`.

- `POST /api/internal/notification-worker`: operator/test trigger; requires the dedicated `WORKER_SECRET` in `x-worker-secret`.
- `GET /api/internal/notification-worker`: sanitized queue/provider configuration metrics; same worker authentication.
- `GET /api/cron/notification-worker`: scheduled entry point; requires `CRON_SECRET`.
- `runNotificationWorker()`: shared implementation used by both routes.

The worker uses the service client only on the server. Neither service credentials nor worker secrets may be exposed to the browser or committed to Git.

## 2. Idempotency and retry behavior

### In-app

- `notifications_outbox_event_id_uidx` uniquely constrains the recipient and `data.outbox_event_id` pair.
- A worker retry after an inbox insert but before outbox completion will not create a second visible inbox row.
- `notification_delivery_logs_event_channel_key` uniquely constrains `(outbox_event_id, channel)`.

### Email — Resend

- Every email request uses the stable provider idempotency key `<outbox-event-uuid>-email`.
- HTTP 429 and 5xx responses and transport errors are retryable using the same key.
- Permanent 4xx provider rejection is terminal.
- Email retry schedule is exponential, beginning at 30 seconds and capped at one hour; maximum five attempts.
- A `sent` status means Resend accepted the API request and returned a provider message ID. It does not prove mailbox delivery. Signed Resend callbacks now update matching records to `delivered` or `failed`.

### SMS — Termii

- Termii's send API does not expose a documented idempotency-key facility in this integration.
- HTTP 429 is retryable.
- A timeout, network failure, missing provider message ID, or 5xx response has an uncertain outcome and is **not blindly retried**. The delivery is marked failed with `provider_outcome_unknown`; an operator must reconcile with Termii before any manual retry.
- Permanent provider rejection is terminal.
- A `sent` status means Termii accepted the API request and returned a provider message ID. It does not prove handset delivery. Signed Termii delivery callbacks now update matching records to `delivered` or `failed`.
- SMS requires all of: `sms_enabled=true`, non-null `sms_consent_at`, a valid verified Nigerian phone number, and a critical allowlisted event.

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
| `RESEND_API_KEY` | Resend TEST/transactional API credential |
| `RESEND_FROM_EMAIL` | Sender address on a domain verified in Resend |
| `RESEND_WEBHOOK_SECRET` | Resend Svix signing secret for delivery callbacks |
| `TERMII_API_KEY` | Termii API credential |
| `TERMII_SENDER_ID` | Approved alphanumeric sender ID (1–11 characters) |
| `TERMII_WEBHOOK_SECRET` | Optional Termii callback HMAC secret; defaults to the Termii API key |
| `WORKER_SECRET` | Dedicated secret for the internal POST/GET worker route |
| `CRON_SECRET` | Bearer secret for the Vercel cron route |
| `WORKER_BATCH_SIZE` | Optional batch size, bounded to 1–50; default 20 |

Never use `SUPABASE_SECRET_KEY` as the worker HTTP secret. Never paste provider credentials into chat, GitHub issues, source files, or logs.

Email links use `getSiteUrl()`, which resolves the configured NetLodge canonical site URL and its known safe fallback.

## 5. Provider delivery receipts

- Register Resend webhook endpoint `POST /api/webhooks/notifications?provider=resend` for `email.delivered`, `email.bounced`, `email.complained`, `email.failed` and `email.suppressed`. The endpoint verifies Svix headers against the raw request body using `RESEND_WEBHOOK_SECRET`.
- Register Termii's delivery-report webhook at `POST /api/webhooks/notifications?provider=termii`. The endpoint verifies `X-Termii-Signature` as HMAC-SHA512 over the raw body, using `TERMII_WEBHOOK_SECRET` or `TERMII_API_KEY`.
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



## 7. Template rendering and language scope

The worker now renders active database templates for the supported lifecycle codes on both in-app and email channels: booking created/cancelled, payment confirmed/failed, and verification approved/rejected. Legacy event aliases map only to their matching lifecycle template. Placeholder values are drawn from the trusted outbox payload and its metadata, unresolved placeholders become empty strings, and subject/body output is bounded before delivery. Template body text is HTML-escaped before email rendering.

The current `notification_templates` schema contains no locale column or locale variants. This implementation therefore uses the existing default template text only; it does not claim Yoruba/Igbo/Hausa localization. Add locale variants only after a language-selection policy and translated copy are approved. SMS remains concise event/payload text rather than template-driven.

## 8. Remaining template and localization coverage

The TEST database contains 21 templates. The worker now renders the supported lifecycle subset documented in section 7. Other existing templates (welcome/account, message, check-in/check-out, review, support-ticket and verification-submitted) are not yet mapped to worker events; they must not be described as delivered through template rendering until their event contracts and placeholder sources are verified.

The current profile/preferences schema has no dedicated locale/language field, and the template schema has no locale key. Yoruba, Igbo and Hausa notification templates are therefore not implemented. This remains a Phase 6 gap unless the owner explicitly excludes localization from release scope. Public-site localization remains separate from dashboard localization.

Before implementing localization, define the supported locale source and fallback policy. Do not infer locale from a user's name or location.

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
- [ ] Template rendering and supported locale fallback are implemented and tested, or explicitly excluded from the release scope by the owner.

No live provider credentials, Production notifications, Production database changes or real-money actions are authorized by this Phase 6 work.
