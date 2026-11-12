# Phase 11 — Support & Operations Domain Audit

## Method
Source-code inspection of all existing support, notification, audit,
storage, and authorization infrastructure. DB catalog verification via
psycopg2 against TEST project `mmepornkpjfuvsmbzrlg`.

## 1. Existing support-related tables and enums

**None.** No tables matching `support`, `ticket`, `complaint`, `dispute`,
`help`, or `inquiry` exist in the `public` schema. Phase 11 creates new
tables (additive).

## 2. Existing user-role and permission definitions

### DB roles (10)
`agent`, `finance_admin`, `landlord`, `operations_admin`, `risk_admin`,
`root_admin`, `student`, `super_admin`, `support_admin`,
`verification_officer`.

### TS UserRole type (8)
`student`, `landlord`, `manager`, `agent`, `verification_officer`,
`support_staff`, `finance_admin`, `super_admin`.

**Mismatch**: DB has `support_admin`; TS uses `support_staff`. The
auth-service.ts `rolePriority` list includes `support_staff` but NOT
`support_admin`, so a user with the `support_admin` DB role falls through
to `student` in the TS session. **Phase 11 fix**: add `support_admin` to
`rolePriority` and map it to `support_staff` (same pattern as
`property_manager` → `manager`).

### Existing support permissions (migration 0010)
| Permission | Mapped to role | Description |
| --- | --- | --- |
| `support.tickets.create` | support_admin | Create support tickets |
| `support.tickets.read` | support_admin | Read support tickets |
| `support.users.read_basic` | support_admin | Read basic user profiles (support scope) |

These are coarse-grained. Phase 11 adds granular permissions for
assignment, escalation, resolution, internal notes, and supervisor
operations. The existing 3 permissions are preserved (no edits to
migration 0010).

### Phase 11 new permissions (proposed)
| Permission | Mapped to roles | Purpose |
| --- | --- | --- |
| `support.tickets.assign` | support_admin, super_admin | Assign/reassign tickets |
| `support.tickets.escalate` | support_admin, super_admin | Escalate tickets |
| `support.tickets.resolve` | support_admin, super_admin | Resolve tickets |
| `support.tickets.close` | support_admin, super_admin | Close tickets |
| `support.tickets.internal_notes` | support_admin, super_admin | Add internal staff-only notes |
| `support.tickets.manage_all` | super_admin | Supervisor: access all queues, workload, metrics |
| `support.tickets.create` (existing) | student, landlord, agent, support_admin | Requesters can also create tickets — extend mapping |

**Important**: the existing `support.tickets.create` is currently mapped
ONLY to `support_admin`. But requesters (student, landlord, agent) also
need to create tickets. Phase 11 extends the role-permission mapping
(additive — no existing mapping removed) to include student, landlord,
and agent.

## 3. Existing notification infrastructure and outbox integration

### Tables
- `notification_outbox` — canonical queue (id, event_type, resource_type,
  resource_id, recipient_id, payload, status, attempts, last_attempt_at,
  delivered_at, error_message, created_at, updated_at,
  processing_lease_expires_at, next_retry_at).
- `notifications` — in-app delivery target (id, user_id, type, title,
  body, data, read_at, created_at).
- `notification_preferences` — per-user prefs (email_enabled, sms_enabled,
  push_enabled, prefs jsonb).

### Worker RPCs (all SECURITY DEFINER)
- `claim_outbox_events(p_limit, p_lease_seconds)`
- `complete_outbox_event(p_event_id)`
- `fail_outbox_event(p_event_id, p_error_message, p_max_attempts)`
- `recover_stalled_outbox_events()`

### Worker routes
- `POST /api/internal/notification-worker` — operator-triggered batch.
- `GET /api/internal/notification-worker` — health check (auth required).
- `GET /api/cron/notification-worker` — Vercel Cron entry (CRON_SECRET auth).

**Reuse decision**: Phase 11 inserts outbox events for ticket lifecycle
events (created, assigned, reassigned, responded, escalated, resolved,
reopened, closed). The existing worker delivers them through the in-app
notifications table. No new worker infrastructure needed.

**Email/SMS**: still not integrated (TD-05/TD-13 carry-forward). Phase 11
does not claim email/SMS delivery.

## 4. Existing audit-log structure

### Table: `audit_logs` (migration 0009)
Columns: `id, actor_user_id, action, resource_type, resource_id,
previous_value, new_value, severity, ip_address, user_agent,
correlation_id, created_at`.

**No `details` column** (confirmed at runtime — Phase 10 F-1 fix uses
`new_value` jsonb).

Append-only: `audit_logs_no_update` and `audit_logs_no_delete` triggers
prevent modifications.

### Audit event type enum
Existing values include `message.sent`, `review.submitted`,
`review.responded`, `review.reported`, `review.moderated`, plus
booking/payment/finance/verification/role events.

**Phase 11 adds**: `support.ticket.created`, `support.ticket.assigned`,
`support.ticket.reassigned`, `support.ticket.responded`,
`support.ticket.escalated`, `support.ticket.resolved`,
`support.ticket.reopened`, `support.ticket.closed`,
`support.ticket.note_added` (for internal notes — audit-only, never
notified).

## 5. Existing file-storage policies and upload mechanisms

### Storage buckets (4)
| Bucket | Public | Purpose |
| --- | --- | --- |
| `property-images` | yes | Marketplace listing photos |
| `room-photos` | yes | Room interior photos |
| `ticket-attachments` | **no** | Support ticket attachments |
| `verification-evidence` | no | KYC documents |

### Existing `ticket-attachments` policies (migration 0018)
- SELECT: `owner = auth.uid()` (uploader-only read)
- INSERT: `authenticated + owner = auth.uid()`
- DELETE: `service_role` only

**Gap**: current SELECT policy only allows the uploader to read. For
support tickets, both the requester and assigned support staff need to
read attachments uploaded by either party. Phase 11 adds a new RLS
policy on `storage.objects` that checks ticket participation (via a
SECURITY DEFINER helper `is_ticket_participant(p_user, p_ticket_id)`)
and allows read access to ticket participants.

### Cloudinary
Cloudinary is used for property/room images (public CDN). For support
attachments, the private Supabase Storage bucket `ticket-attachments` is
appropriate because attachments may contain sensitive information (ID
scans, payment receipts, etc.) that must not be publicly accessible.

**Reuse decision**: use the existing `ticket-attachments` Supabase
Storage bucket with enhanced RLS policies. No Cloudinary for ticket
attachments.

## 6. Existing API authentication and authorization helpers

### Authorization module (`src/lib/auth/authorization.ts`)
- `requireAuth()` — resolves authenticated user + profileId.
- `requireAccountActive()` — requires active account.
- `requirePermission(code)` — checks `has_permission` RPC.
- `requirePermissionAnyOf(...codes)` — any-of permission check.
- `requireRole(name)` — role check (use sparingly; prefer permissions).
- `requirePropertyOwnership(propertyId)` — property owner check.
- `requireActiveAssignment(propertyId)` — agent assignment check.

### Service client (`src/lib/api/service-client.ts`)
- `serviceClient()` — service-role Supabase client (bypasses RLS).
- **Never** used as a shortcut around authorization — only after
  requirePermission has verified the actor's authority.

### Typed server client (`src/lib/supabase/typed-server.ts`)
- `createTypedClient()` — cookie-based, RLS-enforced, typed.

### Response helpers (`src/lib/api/response.ts`)
- `ok(data, meta?)`, `created(data)`, `noContent()`, `fail(code, message, opts?)`.
- `withErrorHandling(fn)` — wraps handlers, converts AuthError to structured responses.

### Validation (`src/lib/api/validation.ts`)
- `uuidSchema`, `uuidParam`, `paginationSchema`, `sortSchema`,
  `koboAmount`, `nairaAmount`.

### Rate limiting (`src/lib/api/rate-limit.ts`)
- `enforceRateLimit(key, tier)` — mutation: 10/min fail-closed; read: 60/min fail-open.
- Uses Upstash Redis (configured in `.env.local`).

**Reuse decision**: all Phase 11 API routes use these existing helpers.
No new auth/response/validation infrastructure.

## 7. Existing frontend layout and dashboard conventions

### Route groups
- `src/app/(public)/` — public marketing pages.
- `src/app/(app)/` — authenticated role-scoped pages (Phase 9.1 added).
- `src/app/api/` — API routes.

### RoleShell (`src/components/shared/role-shell.tsx`)
Client-side shell that renders role-appropriate navigation. The
`roleNavGroups("support_staff")` case already defines nav items for
`/admin/support/tickets`, `/admin/support/escalations`,
`/admin/support/customers`, `/admin/support/reports`,
`/admin/support/knowledge-base`, `/admin/support/conversations`.

**Reuse decision**: use the existing RoleShell. Create pages at the
already-defined nav paths. No new layout infrastructure.

### Existing admin page components
`src/components/admin/admin-page-components.tsx` provides
`AdminPageHeader` (with breadcrumbs), `DetailLayout`, etc.

## 8. Existing rate-limiting and input-validation utilities

Covered in §6 above. Phase 11 applies:
- Rate limiting to ticket creation (`mutation` tier — 10/min).
- Rate limiting to ticket messaging (`mutation` tier — 10/min).
- Rate limiting to queue/list endpoints (`read` tier — 60/min).
- Zod validation on every request body.

## 9. Existing booking, payment, property and verification identifiers

Support tickets may reference:
- `bookings.id` (uuid) — booking-related enquiries.
- `payment_attempts.id` (uuid) — payment enquiries.
- `properties.id` (uuid) — property listing issues.
- `reviews.id` (uuid) — review-related complaints (NOT moderation — that
  uses the existing `review_reports` flow).
- `verification_cases.id` (uuid) — verification appeals.

Phase 11's `support_tickets` table has optional FK columns:
`booking_id`, `payment_attempt_id`, `property_id`, `review_id`,
`verification_case_id` — all nullable, all `ON DELETE SET NULL` (so
deleting the referenced record doesn't cascade-delete the ticket, which
would lose audit history).

**Critical boundary**: support tickets REFERENCE these records but do
NOT change their state. A support ticket about a refund enquiry does not
execute a refund — the refund must go through the existing finance
workflow (`/api/v1/admin/finance/refunds`). Phase 11 APIs never mutate
booking, payment, property, or verification state.

## 10. Existing technical debt relevant to this phase

| TD | Title | Relevance to Phase 11 |
| --- | --- | --- |
| TD-02 | revoke_role TOCTOU | Support staff role revocation has same TOCTOU concern — documented, not blocking. |
| TD-05 / TD-13 | Notification worker live deployment | Support notifications use the same outbox; live delivery unverified. Phase 11 does not claim live delivery. |
| TD-10 | operations_admin in TS types | Similar gap: `support_admin` not in TS UserRole type either. Phase 11 fixes the `support_admin` → `support_staff` mapping in auth-service.ts. |

## Reuse-vs-create decisions

| Component | Decision | Rationale |
| --- | --- | --- |
| Notification outbox | **Reuse** | Existing infrastructure works for ticket events. |
| Audit logs | **Reuse** | Append-only table with `new_value` jsonb. Add `support.*` event types. |
| Storage bucket | **Reuse** `ticket-attachments` | Already private. Add participation-based RLS. |
| Auth helpers | **Reuse** | `requirePermission`, `requireAuth`, `withErrorHandling`. |
| Rate limiting | **Reuse** | `enforceRateLimit` with existing tiers. |
| Frontend RoleShell | **Reuse** | Nav items already defined for support_staff. |
| Messaging infrastructure | **Create new** `ticket_messages` table | Support cases have different authorization (staff + requester) and need internal-note isolation. Overloading Phase 9 conversations would require complex RLS changes and risk leaking unrelated conversations. A dedicated table is cleaner and safer. |
| Support tables | **Create new** | No existing support tables. |
| Support API routes | **Create new** | No existing support API. |
| Support frontend pages | **Create new** | Nav paths exist but pages don't. |

## Architecture summary

Phase 11 creates:
1. **Migration 0054**: `support_tickets`, `ticket_messages`,
   `ticket_assignments`, `ticket_status_history`, `ticket_attachments`
   tables; new permissions; new audit event types; storage policy update;
   `is_ticket_participant` helper function.
2. **API routes**: requester + staff + supervisor endpoints under
   `/api/v1/student/support`, `/api/v1/landlord/support`,
   `/api/v1/agent/support`, `/api/v1/support/tickets`,
   `/api/v1/support/operations`.
3. **Frontend pages**: requester support page (per role), staff queue +
   detail, supervisor dashboard.
4. **Tests**: `scripts/tests/http-phase11.test.ts`.

Phase 11 does NOT create:
- Duplicate messaging system (uses dedicated `ticket_messages` instead
  of overloading `conversations`).
- Duplicate moderation system (review reports use existing
  `review_reports` flow).
- Duplicate notification worker (uses existing outbox).
- Financial execution endpoints (support tickets reference but don't
  change financial state).
