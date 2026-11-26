-- ===========================================================================
-- NetLodge — Migration 0075: Phase 8 — service_worker role + background
-- worker least-privilege model
-- ===========================================================================
-- Addresses the service_worker role gap from the RBAC blueprint audit:
--
--   "service_worker role MISSING — no DB role for background workers;
--    cron routes rely on service_role (bypasses RLS). The blueprint
--    (section 14) wants narrowly scoped per-worker privileges."
--
-- This migration:
--   1. Creates a PostgreSQL NOLOGIN role 'service_worker' (the parent
--      role for all background workers).
--   2. Creates 9 PostgreSQL NOLOGIN per-worker roles (one per cron route).
--   3. Grants service_worker to each per-worker role (role inheritance).
--   4. Inserts 'service_worker' into public.roles (application catalogue).
--   5. Inserts 9 per-worker permission codes into public.permissions.
--   6. Maps all 9 to the service_worker application role.
--
-- ARCHITECTURAL NOTE:
--   The cron routes currently use serviceClient() (Supabase service_role
--   key) which bypasses ALL RLS. Narrowing privileges requires migrating
--   cron routes to use per-worker Supabase auth users or direct PG
--   connections with the NOLOGIN roles. This migration establishes the
--   role + permission catalogue so future work can migrate without
--   redesigning the permission layer.
--
-- All inserts idempotent. TEST-only. No production resources touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Create PostgreSQL NOLOGIN roles
-- ---------------------------------------------------------------------------

-- [PHASE 10 WORKSTREAM C 2026-11-26] The following application-data INSERT
-- statements were removed from this migration and relocated:
--   CATALOGUE (3 INSERTs, tables: public.permissions, public.role_permissions, public.roles) → supabase/bootstrap/reference_data.sql
-- The schema DDL in this migration is unchanged. See Phase 10 report.

do $$
begin
  -- Parent service_worker role
  if not exists (select 1 from pg_roles where rolname = 'service_worker') then
    create role service_worker nologin;
  end if;

  -- Per-worker roles
  if not exists (select 1 from pg_roles where rolname = 'notification_worker') then
    create role notification_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'reconciliation_worker') then
    create role reconciliation_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'retention_worker') then
    create role retention_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'risk_worker') then
    create role risk_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'saved_searches_worker') then
    create role saved_searches_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'security_drift_worker') then
    create role security_drift_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'deletions_worker') then
    create role deletions_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'commissions_worker') then
    create role commissions_worker nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'config_activation_worker') then
    create role config_activation_worker nologin;
  end if;
end $$;

-- Grant service_worker to each per-worker role (inheritance).
-- This means any per-worker role automatically has service_worker's
-- privileges. Future GRANTs on service_worker propagate to all workers.
-- These statements are idempotent — re-granting is a no-op.
grant service_worker to notification_worker;
grant service_worker to reconciliation_worker;
grant service_worker to retention_worker;
grant service_worker to risk_worker;
grant service_worker to saved_searches_worker;
grant service_worker to security_drift_worker;
grant service_worker to deletions_worker;
grant service_worker to commissions_worker;
grant service_worker to config_activation_worker;

-- ---------------------------------------------------------------------------
-- 2. Insert service_worker into the application role catalogue
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 3. Insert per-worker permission codes
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 4. Map all worker permissions to the service_worker application role
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 5. Documentation: per-worker privilege model (target state)
-- ---------------------------------------------------------------------------
-- The following documents the intended privilege scope for each worker.
-- This is NOT enforced yet (cron routes still use service_role) but
-- documents the target state for future privilege narrowing.
--
-- Worker                  | Tables (SELECT)              | Tables (UPDATE)           | Functions (EXECUTE)
-- ------------------------|------------------------------|---------------------------|-------------------------------------------
-- notification_worker     | notification_outbox          | notification_outbox       | claim_outbox_events, complete_outbox_event,
--                         | notifications                | notifications             | fail_outbox_event, recover_stalled_outbox_events
-- reconciliation_worker   | bookings, payment_attempts  | payment_attempts          | (read-only scan, UPDATE reconciliation_notes)
--                         | booking_financial_allocations|                           |
--                         | financial_ledger_entries     |                           |
-- retention_worker        | (various, per policy)        | (various, per policy)     | (cleanup queries)
-- risk_worker             | bookings, payment_attempts  | (none — observational)    | scan_risk_indicators
--                         | referrals, profiles          |                           |
-- saved_searches_worker   | properties, favourites      | notifications             | (insert notifications for matches)
-- security_drift_worker   | roles, permissions           | (none — reporting only)   | (reporting queries)
--                         | role_permissions             |                           |
-- deletions_worker        | profiles, user_roles         | profiles, user_roles      | (cascade cleanup)
-- commissions_worker      | payout_requests              | payout_requests           | (process pending commission payouts)
--                         | booking_financial_allocations|                           |
-- config_activation_worker| platform_config_versions     | platform_config_versions  | activate_scheduled_config
--
-- To implement this model:
--   1. GRANT specific SELECT/UPDATE/EXECUTE to each NOLOGIN role
--   2. Update cron routes to use a per-worker Supabase auth user
--      (create service accounts, sign in via Supabase auth, use the
--      JWT in the cron route's DB client)
--   3. RLS policies can then check has_role(auth.uid(), 'notification_worker')
--      to gate access
--
-- This is documented as future work — the current implementation uses
-- service_role for all cron routes, which is the Supabase-recommended
-- pattern for server-side workers.

-- Done.
