# 05 — Database Schema

**Last updated:** 2026-11-09 (UTC, post Phase 3)
**Database:** NetLodge TEST (`mmepornkpjfuvsmbzrlg`)

---

## 1. Current state: foundational schema APPLIED

Phase 3 implemented and applied the foundational NetLodge schema to the TEST
database. **34 tables, 18 enums, 122 constraints, 112 indexes, 12 triggers.**
11 migrations recorded in `supabase_migrations.schema_migrations`.

See `03-new-architecture.md` for the full design, ERD, and table catalogue.

### public schema object counts

| Object type | Count |
|---|---|
| base tables | 34 |
| enums | 18 |
| functions (3 application + 47 extension-provided) | 50 |
| triggers | 12 |
| constraints (PK/FK/unique/check) | 122 |
| indexes | 112 |

### Tables (34)

`agent_profiles`, `audit_logs`, `campuses`, `cities`, `favourites`,
`landlord_profiles`, `lgas`, `neighbourhoods`, `notification_preferences`,
`notifications`, `permissions`, `profiles`, `properties`,
`property_agent_assignments`, `property_documents`, `property_facilities`,
`property_images`, `property_ownerships`, `referral_codes`, `referrals`,
`role_permissions`, `roles`, `states`, `student_profiles`, `unit_facilities`,
`unit_images`, `units`, `universities`, `user_permissions`, `user_roles`,
`user_status_history`, `verification_cases`, `verification_decisions`,
`verification_documents`.

### Enums (18)

`account_status`, `role_assignment_status`, `verification_status`,
`university_type`, `property_type`, `property_status`, `unit_type`,
`unit_status`, `media_type`, `property_document_type`, `assignment_scope`,
`assignment_status`, `verification_entity_type`, `verification_evidence_type`,
`verification_decision`, `referral_attribution_source`, `referral_status`,
`audit_severity`.

### Seed data

- **Roles:** 10 (student, landlord, agent, support_admin, operations_admin,
  verification_officer, finance_admin, risk_admin, super_admin, root_admin).
- **Permissions:** 55 foundational codes across identity/student/marketplace/
  landlord/agent/verification/support/operations/finance/risk/admin categories.
- **Role-permission mappings:** 67.

---

## 2. Preserved Supabase-managed infrastructure (unchanged)

| | Count |
|---|---|
| auth.users | 36 (preserved) |
| storage buckets | 4 |
| extensions | 5 (pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp) + **citext** (added by 0001) |
| Supabase schemas | 8 |
| Supabase roles | 5 |

---

## 3. Migration inventory

| File | Status | Applied to TEST |
|---|---|---|
| `0000_reset_baseline.sql` | baseline | ✅ Phase 2 |
| `0001_identity_and_roles.sql` | identity + roles | ✅ Phase 3 |
| `0002_role_profiles.sql` | student/landlord/agent profiles | ✅ |
| `0003_locations_and_universities.sql` | location + university directory | ✅ |
| `0004_properties_and_units.sql` | properties, ownership, units, media | ✅ |
| `0005_agent_assignments.sql` | agent delegation | ✅ |
| `0006_verification_records.sql` | verification workflow | ✅ |
| `0007_favourites.sql` | favourites | ✅ |
| `0008_referrals.sql` | referral capability | ✅ |
| `0009_audit_and_notifications.sql` | audit + notifications | ✅ |
| `0010_seed_roles_permissions.sql` | roles + permissions seed | ✅ |

**Migration tracking and database state agree** — all 11 migrations recorded.

---

## 4. Deferred schema (NOT implemented in Phase 3)

Per the spec, Phase 3 implements only the foundational vertical slice. The
following are **designed** (see `03-new-architecture.md` §5) but **not created**:

- **Financial:** bookings, payments, ledger, refunds, payouts, commissions,
  fee configurations, reconciliation (business rules documented; `PAYOUTS_ENABLED`
  remains disabled).
- **Communication:** conversations, messages, attachments.
- **Administration & security:** admin profiles, admin action logs, security
  events, fraud cases, support tickets, account restrictions, platform settings,
  feature flags, system jobs.
- **Notification delivery:** notification templates, delivery logs (in-app
  notifications ARE implemented; email/SMS/push delivery is deferred).

No empty placeholder tables were created for these domains.


## 5. Phase 4 — RLS, Grants & Security-Definer Functions (applied)

**RLS enabled on all 34 application tables. 99 least-privilege policies.**

- 8 SECURITY DEFINER helper functions (migration 0012) + 1 profile-provisioning
  trigger function (migration 0011), all with fixed `search_path = public, auth`.
- Grants (migration 0014): revoked broad defaults from anon/authenticated; anon
  gets SELECT on 15 public-read tables only; authenticated gets DML (RLS-governed);
  service_role ALL (server-side only). EXECUTE on helpers granted to
  authenticated+service_role, revoked from PUBLIC.
- 36 profiles backfilled from auth.users by the 0011 trigger.
- 17 migrations tracked (11 Phase 3 + 6 Phase 4).

See `03-new-architecture.md` for the design and `04-identity-and-authorization.md`
for the full security model. RLS per-table matrix is in
`04-identity-and-authorization.md` §5.
