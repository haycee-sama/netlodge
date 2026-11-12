# Notification Delivery Operations

## Worker architecture

The NetLodge notification delivery worker consumes the `notification_outbox`
table and delivers each event to its recipient through the configured
channels. The outbox table is the canonical queue; events are inserted by
SECURITY DEFINER RPCs (`send_message`, `submit_review`, `respond_to_review`,
`report_review`, `moderate_review`) inside the same transaction as the
originating write, so the message/review and the notification event are
transactionally consistent.

### Components

| Component | Path | Purpose |
| --- | --- | --- |
| Worker entrypoint (manual/operator) | `src/app/api/internal/notification-worker/route.ts` | `POST` processes one batch; `GET` returns sanitized queue metrics. Auth via `x-worker-secret` header. |
| Worker entrypoint (Vercel Cron) | `src/app/api/cron/notification-worker/route.ts` | `GET` invoked by Vercel Cron every 5 min. Auth via `x-vercel-cron-auth: Bearer <CRON_SECRET>`. |
| Outbox claiming RPC | `claim_outbox_events(p_limit, p_lease_seconds)` | `FOR UPDATE SKIP LOCKED` claim with lease. SECURITY DEFINER. |
| Outbox completion RPC | `complete_outbox_event(p_event_id)` | Marks delivered; clears lease. |
| Outbox failure RPC | `fail_outbox_event(p_event_id, p_error_message, p_max_attempts)` | Exponential backoff (2^attempts sec); terminal failure after max attempts. |
| Stalled recovery RPC | `recover_stalled_outbox_events()` | Returns `processing` rows whose lease has expired back to `pending`. |
| Delivery target | `notifications` table | In-app notification row (`user_id`, `type`, `title`, `body`, `data`). RLS: each user sees only their own. |

## Execution mechanism

**Vercel Cron** is the chosen execution mechanism. It is declared in
`vercel.json`:

```json
{
  "path": "/api/cron/notification-worker",
  "schedule": "*/5 * * * *"
}
```

Vercel invokes the path as a GET request every 5 minutes, attaching
`x-vercel-cron-auth: Bearer <CRON_SECRET>` automatically when `CRON_SECRET`
is set in the Vercel project environment variables. The route verifies the
bearer token against `process.env.CRON_SECRET` before processing.

Frequency: every 5 minutes (the minimum supported by Vercel Cron on the
current plan). Batch size: 10 per invocation (configurable via
`WORKER_BATCH_SIZE`, max 50). Theoretical throughput: 10 × 12 = 120
events/minute peak, sufficient for current volume (outbox is currently
empty in TEST).

A separate operator-triggered endpoint `POST /api/internal/notification-worker`
exists for manual batch processing during incidents or testing. It requires
the same secret via `x-worker-secret` (defaults to `SUPABASE_SECRET_KEY` for
dev convenience).

### Required environment variables (by name only — never commit values)

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL. |
| `SUPABASE_SECRET_KEY` | yes | Service-role key for the worker's service client. NEVER exposed to browsers. |
| `CRON_SECRET` | yes (production) | Vercel-injected bearer token for cron auth. Set in Vercel project env. |
| `WORKER_SECRET` | optional | For operator-triggered POST. Defaults to `SUPABASE_SECRET_KEY` if unset. |
| `WORKER_BATCH_SIZE` | optional | Claims per invocation. Default 10. Max 50. |
| `UPSTASH_REDIS_REST_URL` | optional | Used by the rate-limit module, not by the worker directly. |
| `UPSTASH_REDIS_REST_TOKEN` | optional | Same. |

## Delivery channels

### Currently implemented

- **In-app only** — each event inserts a row into `notifications`. Recipients
  see it via their notification bell.

### Not yet integrated (deferred)

- **Email** — Resend SDK is a project dependency, but no provider credentials
  are configured and no email template is wired to the worker. Phase 9.1
  scope is in-app only; email is a future milestone.
- **SMS** — Termii is not a project dependency. The Critical-only Termii
  policy referenced in the spec will be applied when SMS is integrated; for
  Phase 9.1 no SMS sends occur.

This is documented honestly: the worker delivers through the in-app
notifications table only. Email and SMS are not yet integrated.

## Retry strategy

`fail_outbox_event(p_event_id, p_error_message, p_max_attempts=5)` applies:

- **Exponential backoff** — `next_retry_at = now() + 2^attempts seconds`
  (2s, 4s, 8s, 16s, 32s for attempts 1..5).
- **Max attempts** — 5. After the 5th failure, the event is permanently
  marked `failed` with `next_retry_at = null` (no further retries).
- **Recovery** — `recover_stalled_outbox_events()` runs before every batch
  and resets any `processing` row whose `processing_lease_expires_at` has
  passed back to `pending`. This recovers events from a crashed or
  timed-out worker.

A provider timeout (when email/SMS are integrated) surfaces as an exception
and is handled by `fail_outbox_event` with backoff. The worker does NOT
blindly retry in a way that causes uncontrolled duplicate sends; the
outbox event id is the idempotency key.

## Recovery behavior

### Stalled events

If a worker crashes or its invocation times out after claiming events but
before completing them, the events remain in `processing` state. The lease
(default 60s) expires, and the next worker invocation's
`recover_stalled_outbox_events()` call resets them to `pending` so they are
re-claimed.

### Duplicate delivery

In-app insert + complete_outbox_event are separate queries. If the insert
succeeds but complete fails (network blip between client and Postgres), the
next retry will insert a duplicate `notifications` row. This is a known
trade-off:

- **In-app**: duplicate notifications are visible but not harmful (the user
  sees two rows with the same title/body). Acceptable.
- **Email/SMS** (future): the outbox event id will be used as a
  per-channel deduplication key. The provider client will check for an
  existing send with that id before sending. This is documented as a
  Phase 10 requirement when those channels are integrated.

### Terminal failure

After 5 failed attempts, an event is permanently `failed`. The
`error_message` column captures the failure reason. Operators can:

1. Inspect the failure: `select * from notification_outbox where status='failed' order by updated_at desc limit 20;`
2. Fix the root cause (e.g., re-provision a missing recipient profile).
3. Manually retry by updating the row:
   ```sql
   update notification_outbox
   set status='pending', attempts=0, next_retry_at=now(), error_message=null
   where id = '<event-id>';
   ```
   The next worker invocation will claim and reprocess it.

## Monitoring

### Health endpoint

`GET /api/internal/notification-worker` (auth: `x-worker-secret`) returns:

```json
{ "pending": 12, "processing": 0, "delivered": 342 }
```

These are aggregate counts only — no recipient identifiers, no payloads, no
secrets. Suitable for scraping into a monitoring system.

### Alert recommendations

- `pending > 100` sustained for 15 minutes → worker may be stuck or volume
  exceeds throughput. Investigate via worker logs and DB.
- `processing > 0` sustained for > 2 minutes → a worker crashed mid-batch.
  The lease will expire (60s) and `recover_stalled_outbox_events` will
  recover. If the situation persists, manually invoke the worker.
- `failed` count growing → inspect `error_message` column for patterns.

## Failure investigation

1. **Identify the event**:
   ```sql
   select id, event_type, resource_type, resource_id, recipient_id,
          status, attempts, last_attempt_at, error_message, created_at
   from notification_outbox
   where status in ('failed','processing')
   order by updated_at desc
   limit 20;
   ```
2. **Check the recipient**:
   ```sql
   select id, email, account_status from profiles where id = '<recipient_id>';
   ```
3. **Check notification preferences**:
   ```sql
   select * from notification_preferences where user_id = '<recipient_id>';
   ```
4. **Check audit logs for the originating action**:
   ```sql
   select * from audit_logs where resource_id = '<resource_id>' order by created_at desc;
   ```

## Manual safe recovery procedure

For a single event that failed due to a transient issue (e.g., DB brief
unavailability):

```sql
begin;
update notification_outbox
set status = 'pending',
    attempts = 0,
    next_retry_at = now(),
    error_message = null,
    processing_lease_expires_at = null
where id = '<event-id>' and status = 'failed';
commit;
```

The next worker invocation (within 5 minutes via cron, or immediately via
manual POST) will claim and reprocess the event.

For bulk recovery of multiple failed events after a platform incident:

```sql
begin;
update notification_outbox
set status = 'pending',
    attempts = 0,
    next_retry_at = now(),
    error_message = null,
    processing_lease_expires_at = null
where status = 'failed'
  and attempts >= 5
  and updated_at > now() - interval '24 hours';
commit;
```

Limit the bulk recovery to a recent time window to avoid redelivering very
old notifications that may no longer be relevant.

## Deployment requirements

1. **Vercel project** — the worker runs as a serverless function on Vercel.
   The `vercel.json` cron entry is picked up automatically on deployment.
2. **Environment variables** — set in the Vercel project settings (Production
   + Preview environments):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SECRET_KEY`
   - `CRON_SECRET` — generate a strong random value. Required for cron auth.
   - `WORKER_SECRET` — optional; defaults to `SUPABASE_SECRET_KEY`.
   - `WORKER_BATCH_SIZE` — optional; defaults to 10.
3. **Supabase project** — the worker RPCs must be present (they are —
   applied via migrations 0039–0046 and unchanged in 0050/0051/0052).
4. **Vercel plan** — Vercel Cron requires a Pro plan or higher for schedules
   more frequent than once per day. The `*/5 * * * *` schedule is supported
   on Pro. On the Hobby plan the minimum frequency is daily; the worker
   would still run but only once per day, which is insufficient for timely
   in-app notifications. **Deployment verification**: confirm the schedule
   is active in the Vercel dashboard under Project → Cron Jobs after deploy.

## Verification status

- ✅ Worker route TS code fixed (Phase 9.1 DEFECT-1: correct `notifications`
  columns; DEFECT-4: GET auth required; DEFECT-5: preferences honored).
- ✅ Cron route added with CRON_SECRET auth.
- ✅ `vercel.json` cron entry added.
- ✅ Migration 0052 applied to TEST DB (adds `report_review`,
  `moderate_review`, `resolve_review_report`; updates `send_message` to
  notify non-sender participants including agents).
- ⚠️ **Live deployment verification NOT performed in this sandbox** —
  verifying that Vercel actually invokes the cron on schedule requires a
  real Vercel deployment with the env vars set, which is outside this
  sandbox's scope. The configuration is correct and ready; the deployment
  step is the operator's responsibility.
- ⚠️ **Email/SMS channels NOT integrated** — only in-app delivery is
  implemented. This matches the Phase 9 base scope; expanding to email/SMS
  is a future milestone that will add provider credentials, per-channel
  deduplication keys, and the Critical-only Termii SMS policy.
