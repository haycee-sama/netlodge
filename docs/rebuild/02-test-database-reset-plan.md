# 02 — TEST Database Reset Plan

**Status:** APPROVED for execution on the TEST database only.
**Date:** 2026-11-09 (UTC)
**Authorised target:** TEST project `mmepornkpjfuvsmbzrlg`

> This is the **plan**. The executed reset report is `02-test-database-reset.md`.
> The reset is limited to the TEST application schema. **PROD is not reachable
> and must not be modified.**

---

## 1. Preconditions (all verified GO before execution)

| Precondition | Status |
|---|---|
| TEST project ref confirmed (`mmepornkpjfuvsmbzrlg`) | ✅ live re-confirmed |
| No PROD credentials in environment | ✅ physically unreachable |
| `db_connect.py` safety guard active (DSN-ref gate + PROD-marker refusal) | ✅ |
| `pg_dump` 17.11 backup produced (`test_schema_pgdump.sql`) | ✅ 496 KB |
| Backup restore-validated into disposable local PG 17 | ✅ all application objects reproduce |
| Seed data backed up (`test_seed_backup.sql`) | ✅ |
| Authoritative inventory recorded (`test_inventory.json`) | ✅ |
| Audit complete (`01-codebase-and-database-audit.md`) | ✅ |

**Decision: GO.**

---

## 2. Objects to REMOVE (public schema only)

### 2.1 Application base tables (76) — DROP with CASCADE

Dropped via `DROP TABLE IF EXISTS public.<name> CASCADE;` for each. CASCADE
removes dependent constraints, indexes, RLS policies, and triggers attached to
the table. Order is not strictly required because CASCADE handles dependents,
but tables are dropped in a single transaction block for atomicity.

`account_deletion_requests`, `additional_charges`, `agent_bank_accounts`,
`agent_commissions`, `agent_profiles`, `analytics_events`, `audit_logs`,
`audit_logs_safe`*(view, handled in 2.2)*, `booking_modifications`,
`booking_status_history`, `bookings`, `chart_of_accounts`, `consent_records`,
`conversations`, `dispute_evidence`, `dispute_transitions`, `disputes`,
`dsar_requests`, `floors`, `fraud_signals`, `inspection_records`,
`integration_health`, `internal_notes`, `journal_entries`, `journal_lines`,
`knowledge_base_articles`, `kyc_provider_responses`, `kyc_verifications`,
`landlord_bank_accounts`, `landlord_profiles`, `ledger_entries`, `login_alerts`,
`login_events`, `maintenance_requests`, `manager_permissions`, `manager_profiles`,
`messages`, `move_in_out_records`, `neighbourhoods`, `notification_preferences`,
`notifications`, `payments`, `payout_approvals`, `payouts`, `platform_settings`,
`platform_settings_changes`, `profiles`, `properties`, `property_assignments`,
`property_facilities`, `property_images`, `property_rules`, `public_properties`*(view)*,
`push_subscriptions`, `reconciliation_records`, `referral_clicks`, `referrals`,
`refund_components`, `refunds`, `rentable_units`, `reviews`, `saved_properties`,
`saved_searches`, `sms_log`, `student_profiles`, `student_property_fees_paid`,
`support_tickets`, `system_announcements`, `testimonials`, `ticket_attachments`,
`ticket_messages`, `unit_facilities`, `unit_images`, `universities`,
`user_bank_accounts`, `user_roles`, `verification_cases`, `verification_evidence`.

### 2.2 Application views (2)

`DROP VIEW IF EXISTS public.audit_logs_safe;`
`DROP VIEW IF EXISTS public.public_properties;`

(These are dropped explicitly before tables to avoid implicit-cascade ordering
surprises; CASCADE on the table drops would also remove them.)

### 2.3 Application functions / procedures (99)

Dropped individually by signature. Because PG allows overloaded functions,
each is dropped with its argument types to avoid ambiguity. The script
enumerates `pg_proc` rows in `public` and emits
`DROP FUNCTION IF EXISTS public.<name>(<argtypes>) CASCADE;` for each.

This is **dependency-aware**: functions referenced by triggers are dropped after
their triggers (trigger drop happens via table CASCADE first); `CASCADE` on the
function drop removes any remaining dependent objects.

### 2.4 Application enums (54)

After tables/functions are gone, drop each enum type:
`DROP TYPE IF EXISTS public.<name>;` (CASCADE for safety in case any survived).
List: `account_status`, `audit_category`, `audit_severity`, `booking_status`,
`booking_step`, `consent_status`, `consent_type`, `currency_code`,
`deletion_status`, `dispute_status`, `dsar_request_type`, `dsar_status`,
`evidence_status`, `facility`, `furnishing_level`, `inspection_status`,
`integration_category`, `integration_status`, `kyc_provider`, `kyc_status`,
`kyc_verification_status`, `ledger_entry_type`, `maintenance_category`,
`maintenance_priority`, `maintenance_status`, `manager_permission`,
`media_type`, `modification_status`, `notification_type`, `payment_channel`,
`payment_status`, `payout_status`, `priority_level`, `property_status`,
`property_type`, `reconciliation_status`, `refund_reason`, `refund_status`,
`rental_period`, `setting_category`, `setting_change_status`, `setting_type`,
`sms_category`, `sms_status`, `support_team`, `support_ticket_status`,
`testimonial_status`, `unit_status`, `unit_type`, `user_role`,
`verification_entity_type`, `verification_evidence_type`, `verification_status`,
`verification_submission_type`.

### 2.5 Application triggers (36)

All attached to application tables; removed automatically by the table
`CASCADE`. Explicitly verified post-reset that zero triggers remain in
`public`.

### 2.6 Application RLS policies (195) & grants (1,554)

Policies are dropped automatically with their tables. Grants on dropped tables
are removed automatically. Post-reset verification confirms zero public-schema
policies and zero application grants remain.

### 2.7 Legacy migration tracking

The custom `netlodge_internal._migrations` table is **not** dropped (it lives in
`netlodge_internal`, not `public`; preserved per spec — it is not part of the
application reset and is harmless). A fresh, standard
`supabase_migrations.schema_migrations` table is established in §4.

---

## 3. Objects PRESERVED (NOT touched)

| Category | Items |
|---|---|
| Supabase Auth | `auth.*` schema, `auth.users`, sessions, identities — **untouched** |
| Storage | `storage.buckets` (4), storage objects, `storage.*` schema — bucket definitions retained; storage policies retained (will be re-aligned to the new schema in a later phase) |
| Realtime | `realtime`, `_realtime` schemas |
| GraphQL | `graphql`, `graphql_public` schemas |
| Extensions schema | `extensions` schema + installed extensions |
| Vault | `vault`, `supabase_vault` |
| Pooler | `pgbouncer` schema |
| Custom | `netlodge_internal` schema (1 table) — not application |
| System | `pg_catalog`, `information_schema`, `pg_toast*` |
| Extensions | `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp` |
| Roles | `anon`, `authenticated`, `service_role`, `postgres`, `supabase_admin`, etc. |
| **PROD** | Unreachable — no credentials held |

---

## 4. Clean migration baseline

After the reset, establish:

1. A fresh `supabase/migrations/` directory in the repo with an ordered baseline:
   - `0000_reset_baseline.sql` — records that the legacy schema was retired and
     confirms the public schema is empty of application objects. Establishes the
     `supabase_migrations.schema_migrations` tracking table if absent.
2. The actual TEST database public schema is verified empty of application
   objects (only the standard `public` schema shell remains).
3. Migration tracking and database state agree: no legacy migrations are
   claimed as applied; the baseline is the first migration of the new
   architecture.

Subsequent migrations (new identity/authorization schema) are added in the next
milestone — **not** in Phase 2.

---

## 5. Execution safety

- All destructive statements run inside a single transaction with
  `session_replication_role = 'replica'` deferred-FK handling where needed
  (not strictly required since we drop everything, but belt-and-braces).
- Every `DROP` uses `IF EXISTS` so a partial prior state is tolerated.
- The script asserts TEST identity before and after execution.
- A post-reset inventory is produced and compared to the pre-reset inventory.
- The script is idempotent: re-running after a successful reset is a no-op.

---

## 6. Stop / abort conditions

The reset script aborts (and rolls back) if:
- The connected DB is not `mmepornkpjfuvsmbzrlg`.
- Any DROP affects a non-public schema (the script only targets `public`
  application objects enumerated above).
- An unexpected dependency prevents dropping an enumerated object (the script
  logs it and stops rather than improvising).

---

## 7. Recovery

If the reset must be reversed:
`psql ... -f docs/rebuild/backups/test_schema_pgdump.sql` against the TEST
project (where auth/extensions/roles already exist) reconstructs the full
legacy public schema. Seed data via `test_seed_backup.sql`.
