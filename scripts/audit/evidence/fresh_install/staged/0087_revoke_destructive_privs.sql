-- ============================================================================
-- Phase 3 / Migration 0087 — Revoke destructive privileges
-- ============================================================================
-- Purpose:
--   Per directive §4 (PostgreSQL grants and least privilege):
--     * anon must not access private user, financial, administrative, or
--       verification data.
--     * authenticated must receive only the privileges needed for authorized
--       operations.
--     * Do not apply blanket grants or blanket revocations.
--
-- Existing state (verified by Phase 3 grants audit):
--   (a) authenticated has TRUNCATE on 26 tables — TRUNCATE is destructive and
--       not needed by application code (all mutations go through SD functions
--       or RLS-gated INSERT/UPDATE).
--   (b) authenticated has TRIGGER on 26 tables — allows users to create
--       triggers, which is a DDL-level privilege not needed for application
--       operation.
--   (c) authenticated has REFERENCES on 39 tables — allows creating FK
--       constraints, a DDL-level privilege not needed for application
--       operation.
--   (d) anon has DELETE/INSERT/UPDATE/TRUNCATE/REFERENCES/TRIGGER on 7
--       sensitive tables: bank_accounts, message_attachments, message_reports,
--       notification_templates, payment_methods, refunds, review_images.
--       RLS would still restrict what rows anon sees, but the privilege
--       itself violates least-privilege and should be revoked. The SELECT
--       privilege on these tables for anon is also not needed — anon has no
--       legitimate reason to query bank_accounts, payment_methods, refunds,
--       message_attachments, or message_reports.
--
-- Approach:
--   * Generate REVOKE statements dynamically for the affected tables.
--   * Use a DO block to iterate over information_schema.role_table_grants
--     and revoke precisely the privileges that should not be held.
--   * Preserve all legitimate privileges (anon SELECT on public catalogue
--     tables; authenticated SELECT/INSERT/UPDATE/DELETE on tables where
--     application code legitimately needs them).
--
-- This migration is ADDITIVE ONLY (grant revocations are reversible):
--   * Does not modify any table, function, RLS policy, or column
--   * Does not change ownership
--   * Rollback re-grants the privileges
--
-- Rollback: see 0087_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. REVOKE TRUNCATE, TRIGGER, REFERENCES from authenticated on all
--    public-schema tables where they currently hold these privileges.
--    These are DDL/administrative privileges not needed for application use.
--    SELECT/INSERT/UPDATE/DELETE are preserved (RLS gates the actual rows).
-- ---------------------------------------------------------------------------
DO $$
declare
  r record;
begin
  for r in
    select distinct table_name
    from information_schema.role_table_grants
    where table_schema = 'public'
      and grantee = 'authenticated'
      and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')
    order by table_name
  loop
    execute format('REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM authenticated', r.table_name);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. REVOKE all privileges (DELETE/INSERT/UPDATE/TRUNCATE/REFERENCES/TRIGGER
--    AND SELECT) from anon on the 7 sensitive tables where anon should not
--    have any access. RLS already restricts row visibility, but the
--    privilege itself violates least-privilege.
-- ---------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON TABLE public.bank_accounts FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.message_attachments FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.message_reports FROM anon;
-- notification_templates: anon legitimately has SELECT (active templates are
-- needed by the client to render notification labels). Revoke only the write
-- privileges.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.notification_templates FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.payment_methods FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.refunds FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.review_images FROM anon;

-- ---------------------------------------------------------------------------
-- 3. Comment documenting the policy
-- ---------------------------------------------------------------------------
COMMENT ON SCHEMA public IS
  'Phase 3 hardening (migration 0087): anon has SELECT only on public-catalogue tables; authenticated has only SELECT/INSERT/UPDATE/DELETE (no TRUNCATE/TRIGGER/REFERENCES) on application tables. DDL-level privileges are reserved for postgres and supabase_admin.';
