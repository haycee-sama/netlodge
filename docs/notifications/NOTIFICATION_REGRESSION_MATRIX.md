# Notification regression matrix

Run the unit suite with `bun run test:unit`. Run the SQL contract assertions after applying the notification migrations to a disposable Supabase database:

```sql
\i supabase/tests/notification_delivery_contract.sql
```

| Scenario | Automated coverage | Required release check |
|---|---|---|
| Resend credentials absent | Provider adapter returns `skipped`; no network call | Confirm inbox still appears and worker completes the event |
| Termii credentials absent | Provider adapter returns `skipped`; no network call | Confirm no SMS request is attempted |
| Resend duplicate event | Stable event-derived idempotency header; unique ledger row | Run two workers concurrently and verify one provider message |
| Duplicate in-app event | Unique (user, outbox_event_id) index | Replay the same outbox event and verify one inbox row |
| Concurrent workers | SQL claim RPC asserts `FOR UPDATE SKIP LOCKED` | Invoke cron and internal workers concurrently; verify no overlapping active leases |
| Provider outage | Resend/Termii 503 adapter tests return retry | Verify exponential backoff and max-attempt dead-letter state in disposable DB |
| Termii ambiguous timeout | Adapter returns outcome-unknown, not retry | Confirm no automatic resend after lease expiry; reconcile provider manually |
| SMS opt-in absent | Database default false and consent timestamp assertion | Confirm legacy true rows without consent timestamp are skipped |
| Invalid/unverified phone | Nigerian number normalization unit tests; worker requires verified phone | Confirm invalid and unverified phone records are skipped |
| Revoked/expired delegation | Worker checks approved status, revoked_at, starts_at and expires_at for booking, conversation, inspection, maintenance, complaint and task alerts | Revoke assignment after enqueue but before delivery; verify agent channel is skipped |
| Delegated maintenance assignment revoked | Maintenance assignment event and resource resolver check the assignment record | Unassign an agent after enqueue; verify no subsequent maintenance content is sent |
| Reviewer reassignment | Worker checks current verification_case_assignments row | Reassign a case before delivery; old reviewer must not receive case content |
| Owner-only listing changes | Agent listing route resolves current property_ownerships | Update a listing as an agent; all current owners receive one in-app notice |
| Insufficient agent scope | Worker restricts booking alerts to property_manager/full_authorized_manager | Test listing_agent cannot receive booking-operation alerts |
| Reviewer reassignment | Worker checks current verification_case_assignments row | Reassign a case before delivery; old reviewer must not receive case content |
| Cross-account inbox access | User-scoped list/read/read-all APIs and RLS | Use two isolated test accounts; verify list, mark-one and read-all cannot cross users |
| Failed business transaction | DB triggers run in the business transaction | Force the business RPC to roll back and verify no outbox row survives |
| Provider configuration visibility | Admin endpoint returns booleans only | Verify non-admin gets denied and no secret/contact field is returned |

## Release-blocking manual/integration checks

The repository unit suite cannot prove live PostgreSQL concurrency, RLS isolation, Vercel Cron invocation, or provider behavior. These must pass against a disposable Supabase project and test provider accounts before production rollout. Do not use real customer phone numbers or email addresses for these checks.
