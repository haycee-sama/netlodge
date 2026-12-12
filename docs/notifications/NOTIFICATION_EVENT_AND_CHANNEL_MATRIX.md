# NetLodge notification programme

Branch: `feature/agent-delegated-operations`

## Delivery contract

1. The in-app notification is the durable baseline and is created without any third-party credentials.
2. Email, SMS and web-push are independent optional channels. Missing credentials create a visible configuration/skip outcome; they never fail the business action or block in-app delivery.
3. Preferences may suppress external channels. They must not suppress the in-app inbox. `push_enabled` controls browser/device push only; it is not an in-app inbox switch.
4. Every event has a stable event/idempotency key. Each channel has its own delivery state in `notification_delivery_logs`; an email failure must not cause a duplicate in-app notification.
5. External sends are best-effort with bounded retries, exponential backoff, provider timeouts, redacted diagnostics and a dead-letter state. Provider acceptance is not proof of delivery; delivery receipts/webhooks update provider status where supported.
6. Never put credentials, payment instruments, full bank details, identity documents, OTPs, or sensitive verification evidence in notification content. Link to an authenticated page instead.
7. Respect account status, role assignment, ownership, active agent delegation and least-privilege recipient resolution at event creation time. Never fan out to every user with a role name unless that is the intended workflow.

## Role/event/channel matrix

| Event / actor | Recipient | In-app | Email | SMS |
|---|---|---:|---:|---:|
| Student submits booking request | Property owner / currently assigned agent (only if their delegated scope permits handling bookings) | Required | Yes | No |
| Booking accepted, rejected, expired or cancelled | Student; landlord; assigned agent only when operationally affected | Required | Yes | Critical state changes |
| Payment initialized / pending | Student | Required | Receipt/status email | No |
| Payment confirmed / late payment / reconciliation exception | Student + landlord; finance staff for exceptions | Required | Yes | Confirmed payment or urgent exception |
| Payment failed / retry required | Student | Required | Yes | Yes for actionable failure |
| Refund requested / approved / rejected / paid | Student + finance reviewer / landlord when their balance is affected | Required | Yes | Refund paid or urgent action |
| Payout requested | Landlord; finance queue | Required | Yes | No |
| Payout approved / rejected / processing / settled / reversed | Landlord + authorized finance/admin approvers as appropriate | Required | Yes | Settled or reversed |
| Property created / edited / submitted for verification | Landlord; assigned agent only if in scope; verification queue on submission | Required | Submission and decision email | No |
| Property verification needs evidence / approved / rejected | Landlord; assigned agent only for permitted operational follow-up; reviewing officer for assignment | Required | Yes | Final decision only when time-sensitive |
| Room/floor bulk upload succeeded / partially failed | Landlord; delegated agent only when they initiated it | Required | Summary email for large jobs | No |
| Agent invitation / assignment created | Agent + landlord/assigning admin | Required | Yes | Invitation expiry only if configured |
| Agent accepts / declines / assignment expires / revoked | Landlord and affected agent | Required | Yes | Revocation only when urgent |
| Agent performs delegated action | Property owner; student/tenant only if the action affects their booking | Required | Digest or material state change | No |
| Maintenance request submitted | Landlord / responsible property manager | Required | Yes | Urgent safety/utility issue |
| Maintenance assigned / scheduled / resolved | Student/occupant and responsible landlord/agent | Required | Yes | Urgent disruption only |
| New conversation message | Other conversation participant(s), not sender | Required | Preference-based digest; immediate for opted-in users | Never by default |
| Review submitted / response / moderation | Relevant student/landlord; moderation queue for reports | Required | Yes for material moderation | No |
| Support ticket created / reply / assignment / escalation / resolution | Requester + assigned support staff; supervisor only on escalation | Required | Yes | Critical SLA/security escalation only |
| Verification officer assigned a case | Assigned officer; supervisor queue if unassigned | Required | Yes | No |
| Admin action approval requested / approved / rejected | Maker and checker; requester | Required | Yes | Sensitive/high-risk approval only |
| Role grant / revoke / privileged-account change | Affected user + authorized security/admin reviewers | Required | Yes | Yes for super-admin/root-admin/security changes |
| Suspicious login / session revocation / account lock | Account owner + security responders | Required | Yes | Yes for high-confidence critical alerts |
| System outage / security incident | On-call admin/security roles, scoped by incident | Required | Yes | Yes |
| Marketing / promotions / saved-search engagement | Explicitly opted-in user only | Optional | Opt-in only | Prohibited by default |

## Channel policy

- **Always in-app:** business lifecycle changes, messages, approvals, support activity, role/delegation changes, security and finance events.
- **In-app + email:** important state transitions, requests requiring a response, receipts, verification decisions, payout/refund updates, support ticket updates.
- **Add SMS:** urgent, time-sensitive, high-consequence events only: payment failure needing action, confirmed payment, cancellation, payout settlement/reversal, critical account/security alerts and urgent service disruption.
- **Do not SMS:** routine messages, marketing, browsing activity, ordinary status updates, low-risk reminders, or any event where SMS adds no actionable value.
- **No sensitive payloads:** SMS/email content is a short summary plus a secure sign-in link. Never include full bank account numbers, passwords, OTPs, ID numbers or payment credentials.

## Role-specific recipient rules

- **Student:** own booking/payment/refund/verification/support/message/review events; property-owner messages only for properties they are actively booking or occupying.
- **Landlord:** only their owned/managed properties, inventory, bookings, tenant maintenance, payouts and relevant agent assignments.
- **Agent:** only currently active assignments and explicitly delegated scopes. Assignment expiry/revocation immediately ends future event visibility. No automatic access to landlord-wide finance or private student data.
- **Verification officer:** assigned cases and work-queue events; never unrelated landlord finance or student booking details.
- **Support staff:** assigned tickets and queue escalations; only minimum requester context needed to resolve the ticket.
- **Finance staff:** payment exceptions, refund/payout queues and reconciliation events required by their finance permissions.
- **Manager:** only operational domains and teams explicitly within manager scope; no implicit super-admin privileges.
- **Super-admin / root-admin:** privileged security and platform events according to their distinct capabilities. Avoid broadcasting ordinary customer events to all admins.
- **System workers:** no user-facing recipient role; emit operational alerts only to the configured on-call/security recipients.

## Existing implementation findings (branch audit)

- Existing durable `notification_outbox` and lease-based worker are present.
- Existing worker inserts in-app rows and attempts Resend email, but email is not independently recorded/retried after in-app completion.
- Existing worker currently treats `push_enabled=false` as suppression of the in-app inbox. This conflates web push with in-app and must be corrected.
- Termii helper exists, but the outbox worker does not dispatch SMS through it.
- `sendEmailNotification` is a compatibility no-op; it must not be treated as an email sender.
- Student list/read endpoints exist; dedicated landlord and agent list/read APIs are absent in this branch audit.
- Landlord preference API is currently the only role-specific preference surface found. Preferences should be shared across roles because they belong to the user, not the active role.
- Notification producers must be audited across booking, payment, verification, property, inventory, assignment, messaging, maintenance, reviews, support, payouts/refunds, role administration and security. A helper existing in the codebase does not prove an event producer calls it.

## Implementation phases and acceptance gates

### Phase A — event coverage
Create a typed event catalogue and central recipient resolver. Instrument every committed state transition at the transaction boundary (prefer transactional outbox inserts from the RPC/trigger where possible). Verify every role/action above against actual route and RPC call sites. Do not emit on failed/rolled-back mutations.

### Phase B — durable per-channel ledger
Use `notification_delivery_logs` with a unique (outbox event, channel) key. In-app, email, SMS and web-push are independent. In-app insertion must be idempotent by outbox event ID. External retries must never reinsert the in-app notification.

### Phase C — provider adapters
Resend: require a real API key and verified sender; check provider-level errors, timeouts and response IDs.
Termii: require a real API key and approved sender ID; normalize Nigerian numbers; validate consent/preferences; redact phone numbers in logs.
Web Push: require VAPID public/private keys and endpoint subscriptions. `push_enabled` controls this channel only.
Missing credentials: record `skipped` with a non-sensitive reason and keep in-app delivery operational.

### Phase D — preferences and UX
One shared settings API for all roles; separate in-app, email, SMS and web-push controls plus category-level preferences. Critical legal/security notices may be mandatory where lawful; do not silently override opt-outs for marketing. Add notification inbox, unread counts, mark-one/read-all, pagination, realtime refresh and clear channel status in admin operations.

### Phase E — operations and tests
Add authenticated aggregate queue health, per-channel delivery metrics, stuck leases, retry/dead-letter views, provider configuration readiness (never expose secrets), and tests for no credentials, partial credentials, provider timeout, provider rejection, duplicate worker execution, preference suppression, invalid phone, recipient isolation, revoked delegation and failed business transaction rollback.

## Important limitation

This branch-only change does not apply migrations to the connected Supabase project or configure Vercel secrets. Those are separate deployment actions. Do not mark provider delivery as live until real credentials, sender verification, cron invocation and end-to-end provider tests pass.
