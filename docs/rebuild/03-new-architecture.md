# 03 — New NetLodge Database Architecture

**Last updated:** 2026-11-09 (UTC, post Phase 3)
**Author:** Principal Database Architect
**Status:** Foundational schema implemented & applied to TEST; verified by 38 automated tests.

---

## 1. Overview

The new NetLodge database is a clean, relational, RBAC+PBAC+ABAC+ReBAC
foundation built from the approved role & permission specification. It replaces
the retired legacy schema entirely. Auth credentials remain in Supabase Auth
(`auth.users`); application identity and authorization live in the `public`
schema.

### Design principles

- **One identity, multiple roles.** `profiles` is 1:1 with `auth.users`. A user
  may hold several active roles via `user_roles` (e.g. student + referrer,
  landlord + referrer).
- **Referrer is a capability, not a role.** Modelled in `referral_codes` /
  `referrals`, independent of the role system.
- **Ownership ≠ management.** `property_ownerships` records who owns a property;
  `property_agent_assignments` records delegated management. Separate tables.
- **Verification ≠ authorization.** Each role profile carries its own
  `verification_status`; having a role does not mean verified.
- **Account status is an independent gate.** A suspended user
  (`account_status='suspended'`) keeps role rows, but authorization helpers
  (Phase 5) check account_status — suspension blocks access even if a role
  assignment still exists.
- **Administrative authority is never user-editable metadata.** It lives only in
  `roles`/`permissions`/`user_roles`/`user_permissions`, protected server-side.
  `root_admin` is not API-assignable.
- **Money in kobo (bigint).** Rent, fees, and all future financial amounts are
  stored in kobo; naira is a display concern.
- **Property → Units → Booking.** The bookable entity is a `unit`, not a
  property. A property may contain many units.

---

## 2. Entity Relationship Diagram (Mermaid)

```mermaid
erDiagram
    auth_users ||--|| profiles : "1:1"
    profiles ||--o{ user_roles : "has"
    profiles ||--o{ user_permissions : "has"
    profiles ||--o{ user_status_history : "logged"
    roles ||--o{ user_roles : "assigned"
    roles ||--o{ role_permissions : "grants"
    permissions ||--o{ role_permissions : "granted-by"
    permissions ||--o{ user_permissions : "override"

    profiles ||--o| student_profiles : "1:1"
    profiles ||--o| landlord_profiles : "1:1"
    profiles ||--o| agent_profiles : "1:1"

    states ||--o{ lgas : "has"
    states ||--o{ cities : "has"
    lgas ||--o{ cities : "in"
    cities ||--o{ neighbourhoods : "has"
    states ||--o{ universities : "in"
    cities ||--o{ universities : "in"
    universities ||--o{ campuses : "has"
    student_profiles }o--|| universities : "attends"

    profiles ||--o{ property_ownerships : "owns(as landlord)"
    properties ||--o{ property_ownerships : "owned by"
    properties ||--o{ units : "contains"
    properties ||--o{ property_facilities : "has"
    properties ||--o{ property_images : "has"
    properties ||--o{ property_documents : "has"
    units ||--o{ unit_facilities : "has"
    units ||--o{ unit_images : "has"
    properties ||--o{ property_agent_assignments : "assignment target"
    profiles ||--o{ property_agent_assignments : "landlord"
    profiles ||--o{ property_agent_assignments : "agent"

    profiles ||--o{ verification_cases : "entity"
    properties ||--o{ verification_cases : "entity"
    verification_cases ||--o{ verification_documents : "has"
    verification_cases ||--o{ verification_decisions : "history"

    profiles ||--o{ favourites : "saves"
    properties ||--o{ favourites : "saved"
    units ||--o{ favourites : "saved-unit"

    profiles ||--o| referral_codes : "owns code"
    profiles ||--o{ referrals : "referrer"
    profiles ||--o{ referrals : "referred"

    profiles ||--o{ audit_logs : "actor"
    profiles ||--o{ notifications : "receives"
    profiles ||--o| notification_preferences : "1:1"
```

---

## 3. Implemented schema (Phase 3 — applied to TEST)

**34 tables, 18 enums, 122 constraints, 112 indexes, 12 triggers. 11 migrations
recorded.**

### 3.1 Identity & authorization

| Table | Purpose | Key columns |
|---|---|---|
| `profiles` | General user identity, 1:1 with auth.users | id, auth_user_id (FK→auth.users CASCADE), email (citext UNIQUE), account_status, email_verified_at, phone_verified_at |
| `roles` | Role catalogue (10 seeded) | name UNIQUE, is_administrative, is_assignable_via_api |
| `permissions` | Permission catalogue (55 seeded) | code UNIQUE, category |
| `role_permissions` | Role→permission mapping (67 seeded) | PK(role_id, permission_id) |
| `user_roles` | Multi-role assignment | user_id, role_id, status(pending/active/revoked), assigned_by, expires_at, revoked_at — partial UNIQUE active per (user,role) |
| `user_permissions` | Explicit per-user overrides | user_id, permission_id, granted, reason |
| `user_status_history` | Append-only account status transitions | previous_status, new_status, changed_by, reason |

### 3.2 Role-specific profiles

| Table | Purpose | Verification |
|---|---|---|
| `student_profiles` | 1:1 with profiles; university, matric, dept/faculty/level | verification_status |
| `landlord_profiles` | 1:1; company_name | verification_status, payouts_enabled (separately gated) |
| `agent_profiles` | 1:1; professional_title, agency_name | verification_status |

`verification_status` enum: `not_submitted, pending, under_review, approved,
rejected, resubmission_required, expired`.

### 3.3 University & location directory

`states → lgas → cities → neighbourhoods` (normalized hierarchy).
`universities` (federal/state/private) in a state, optionally a city.
`campuses` per university. `properties` reference state/city/neighbourhood/
university by FK — no uncontrolled location text. PostGIS NOT installed (location
need is directory-based filtering; lat/lng stored as numeric for future use
without requiring PostGIS).

### 3.4 Properties, ownership, units & media

| Table | Purpose |
|---|---|
| `properties` | Property master: name, type, status, location FKs, address, lat/lng, house_rules, published_at |
| `property_ownerships` | Ownership rows (supports co-ownership): property_id, landlord_user_id, ownership_share (0–100, CHECK), is_primary_owner — UNIQUE(property, landlord) |
| `units` | **The bookable entity.** unit_type, status, capacity, rent_kobo, caution_fee_kobo, legal_fee_kobo (all CHECK ≥ 0) |
| `property_facilities` / `unit_facilities` | M:N facility tags |
| `property_images` / `unit_images` | Media metadata (storage_path → Supabase Storage); media_type, is_cover, display_order |
| `property_documents` | Private ownership/inspection evidence metadata (storage_path → private verification-evidence bucket) |

`property_status`: `draft, pending_verification, verified, rejected, published,
unpublished, archived, suspended`.
`unit_type`: `single_room, self_contain, shared_room, bed_space, apartment,
studio`.
`unit_status`: `available, held, occupied, maintenance, off_market`.

### 3.5 Landlord-approved agent assignments

`property_agent_assignments` — the core delegated-authorization table:
property_id, landlord_user_id, agent_user_id, scope
(`listing_agent/property_manager/full_authorized_manager`), status
(`pending/approved/rejected/expired/revoked`), approved_by, approved_at,
starts_at, expires_at, revoked_at, revoked_by, rejection_reason. CHECK
`agent_user_id <> landlord_user_id`. Partial UNIQUE index on (property, agent)
WHERE status='approved'.

### 3.6 Verification records

`verification_cases` (entity_type student/landlord/agent/property, with a CHECK
that exactly one of entity_user_id / entity_property_id is set), 
`verification_documents` (metadata → private storage), 
`verification_decisions` (append-only decision history).

### 3.7 Favourites

`favourites` — user_id, property_id, unit_id (nullable); UNIQUE(user, property,
unit). Anonymous cannot favourite (RLS in Phase 5 requires authenticated).

### 3.8 Referral capability

`referral_codes` (one code per user, UNIQUE user_id, UNIQUE code) and
`referrals` (referrer, referred [UNIQUE], referral_code, attribution_source,
status pending/qualified/disqualified/locked). CHECK `referrer <> referred`.
**No commission tables in Phase 3** — designed so future bookings can associate
reliably via `referrals.referred_user_id`.

### 3.9 Audit & notifications

`audit_logs` — append-only (UPDATE/DELETE blocked by `prevent_update` /
`prevent_delete` trigger functions); actor, action, resource_type/id,
previous/new_value jsonb, severity, ip, user_agent, correlation_id.
`notifications` — user_id, type, title, body, data jsonb, read_at.
`notification_preferences` — per-user email/sms/push toggles + prefs jsonb.

---

## 4. Naming conventions

- Tables: `snake_case`, plural (`profiles`, `units`).
- Enums: `snake_case` singular (`account_status`, `property_type`).
- Foreign keys: `<entity>_id` (`property_id`, `landlord_user_id`).
- Timestamps: `*_at` (`created_at`, `updated_at`, `approved_at`), `timestamptz`,
  default `now()`.
- Money: `*_kobo` (`rent_kobo`), `bigint`.
- Booleans: `is_*` / `*_enabled`.
- UUID PKs: `id uuid primary key default extensions.uuid_generate_v4()`.

### Intentional deviations

- `property_ownerships` is a separate table (not a `landlord_id` column on
  `properties`) to support co-ownership and ownership transfer without rewriting
  the property row.
- `verification_status` is duplicated on each role profile AND on
  `verification_cases` — the profile column is a fast-access cache; the cases
  table holds full history. Authorization helpers read the profile column.
- Facilities are free-text tags in M:N tables (not a fixed enum) to allow
  landlords to describe amenities flexibly; RLS will still govern writes.

---

## 5. Deferred financial architecture (DESIGNED, NOT implemented)

The complete target accounts for future financial operations per the business
rules. **None of these tables exist in Phase 3.** They are documented here so
the next milestones can implement them without restructuring the foundation.

### Business rules preserved (to be enforced server-side when implemented)

| Item | Rule |
|---|---|
| Service fee | 5.5% of rent, paid by student to NetLodge, non-refundable |
| Finding/agent fee | 10% of rent. Eligible referrer → referrer; no referrer or different-property → NetLodge; same-property renewal → no 10% |
| Caution fee | Landlord-defined |
| Legal fee | Landlord-defined |
| Payout fee | Landlord bears |
| Money storage | Kobo (bigint) internally; naira for display |
| Ledger | Immutable, append-only; corrections via reversing entries |
| Sensitive finance ops | Two-person approval (initiator ≠ approver) |
| `PAYOUTS_ENABLED` | Remains disabled |

### Planned future tables (NOT created in Phase 3)

`bookings`, `booking_items`, `booking_status_history`, `booking_cost_breakdowns`,
`booking_cancellations`, `booking_checkins`, `booking_checkouts`,
`booking_documents`, `payments`, `payment_webhook_events`, `payment_methods`,
`financial_ledger`, `ledger_entries`, `fee_configurations`,
`fee_configuration_history`, `booking_fee_breakdowns`, `refunds`, `payouts`,
`payout_approvals`, `payout_transfers`, `bank_accounts`, `settlements`,
`reconciliation_records`, `commissions`, `commission_allocations`.

### Deferred domain tables (NOT created)

`conversations`, `conversation_participants`, `messages`, `message_attachments`,
`notification_templates`, `notification_delivery_logs`, `admin_profiles`,
`admin_role_assignments`, `admin_action_logs`, `security_events`, `fraud_cases`,
`support_tickets`, `support_ticket_messages`, `account_restrictions`,
`platform_settings`, `feature_flags`, `system_jobs`.

No empty placeholder tables were created for these domains.

---

## 6. Migration sequence (11 total)

| # | File | Domain |
|---|---|---|
| 0000 | `0000_reset_baseline.sql` | Reset baseline (Phase 2) |
| 0001 | `0001_identity_and_roles.sql` | profiles, roles, permissions, user_roles, user_permissions, user_status_history + set_updated_at + citext |
| 0002 | `0002_role_profiles.sql` | student/landlord/agent profiles + verification_status enum |
| 0003 | `0003_locations_and_universities.sql` | states/lgas/cities/neighbourhoods/universities/campuses + student_profiles.university FK |
| 0004 | `0004_properties_and_units.sql` | properties, ownerships, units, facilities, images, documents + property/unit enums |
| 0005 | `0005_agent_assignments.sql` | property_agent_assignments + scope/status enums |
| 0006 | `0006_verification_records.sql` | verification_cases/documents/decisions + enums |
| 0007 | `0007_favourites.sql` | favourites |
| 0008 | `0008_referrals.sql` | referral_codes, referrals + enums |
| 0009 | `0009_audit_and_notifications.sql` | audit_logs (append-only), notifications, notification_preferences + prevent_update/prevent_delete |
| 0010 | `0010_seed_roles_permissions.sql` | 10 roles + 55 permissions + 67 role-permission mappings (idempotent) |

All migrations are ordered by FK dependency, idempotent (`ON CONFLICT DO
NOTHING` / `IF NOT EXISTS`), and recorded in `supabase_migrations.schema_migrations`.

---

## 7. Security considerations (design; RLS implemented in Phase 5)

The schema is designed so proper RLS can be applied without restructuring:

| Table | RLS intent | Access |
|---|---|---|
| `profiles` | enabled | self read/write; admin read |
| `roles`, `permissions`, `role_permissions` | enabled | public read (catalogue); admin write only |
| `user_roles`, `user_permissions`, `user_status_history` | enabled | self read; admin write only (no self-escalation) |
| `student_profiles` etc. | enabled | self read/write; verification_officer read; admin read |
| `properties` | enabled | public SELECT where status='published'; landlord/agent scoped by ownership/assignment |
| `property_ownerships` | enabled | landlord self; admin |
| `units` | enabled | public SELECT via published property; landlord/agent scoped |
| `property_documents`, `verification_documents` | enabled | private — landlord/verification_officer only; never anonymous |
| `property_agent_assignments` | enabled | landlord + agent self; admin |
| `favourites` | enabled | self only |
| `referral_codes`, `referrals` | enabled | self only (own code + own referrals); admin |
| `audit_logs` | enabled | admin read; INSERT only (append-only enforced by trigger) |
| `notifications`, `notification_preferences` | enabled | self only |

**Sensitive columns:** `email`, `phone`, `avatar_url`, `matric_number`,
`property_documents.storage_path`, `verification_documents.storage_path`,
bank-account fields (future). Never exposed to anonymous.

**Service credentials:** never in browser code; `service_role` used server-side
only (Phase 5 enforces).

---

## 8. Test results

`scripts/db/schema_test.py` — **38 passed, 0 failed.** Covers:

- Structural: tables created, roles/permissions/role_permissions seeded,
  root_admin not API-assignable, audit append-only triggers present, rent_kobo
  is bigint, FKs and unique constraints exist.
- Behavioral (rolled back): multi-role assignment, duplicate-active-role
  rejected, multi-property ownership, multi-unit per property, property-specific
  agent assignment, no assignment to other property, duplicate approved
  assignment rejected, agent-as-own-landlord rejected (CHECK), expired
  assignment not counted as approved, revoked assignment no longer approved,
  referral capability without exclusive role, self-referral rejected, kobo
  monetary precision, negative rent rejected (CHECK), FK violation rejected,
  audit_logs INSERT ok + UPDATE/DELETE rejected (append-only), suspended user
  status retained.
- Migration tracking: all 11 migrations recorded consistently.

---

## 9. Outstanding questions / ambiguities

- **Facilities taxonomy:** modelled as free-text tags now. If a fixed catalogue
  is later required (for consistent filtering UI), a `facilities` reference table
  can be added without breaking existing data.
- **Co-ownership share semantics:** `ownership_share` numeric(5,2) is stored but
  its enforcement (sum to 100 per property) is not yet a CHECK constraint (would
  require a trigger for multi-row validation). Deferred to when co-ownership is
  exercised in practice.
- **Property verification re-verification:** the lifecycle allows re-submission;
  the exact trigger to reset `published_at` on material change is deferred to
  Phase 5 (verification workflow).

These are documented assumptions/recommendations, not silent decisions.
