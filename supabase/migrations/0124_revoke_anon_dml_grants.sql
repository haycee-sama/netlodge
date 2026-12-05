-- ===========================================================================
-- NetLodge — Migration 0124: Revoke unnecessary anon DML grants
-- ===========================================================================
-- The audit found that 4 tables have full DML grants (INSERT, UPDATE, DELETE,
-- TRIGGER, TRUNCATE, REFERENCES) granted to the `anon` role. While RLS
-- policies already block anon from accessing these tables, the grants are
-- unnecessary and represent a defense-in-depth gap — if RLS were ever
-- accidentally disabled, anon would have full write access.
--
-- Tables and their intended access paths (all via SECURITY DEFINER RPCs
-- or service_role, never via direct anon client queries):
--
--   property_ownership_transfers:
--     RLS: select_participant_or_admin (SELECT), all_service_role (ALL)
--     Write path: transfer_property_ownership RPC (service_role)
--     Anon need: SELECT only (for RLS policy evaluation on related tables)
--
--   retention_policies:
--     RLS: select_admin (SELECT), insert_service (INSERT), update_service (UPDATE)
--     Write path: run_retention RPC / cron routes (service_role)
--     Anon need: SELECT only (configuration catalogue, RLS-restricted to admin)
--
--   retention_runs:
--     RLS: select_admin (SELECT), insert_service (INSERT)
--     Write path: run_retention RPC / cron routes (service_role)
--     Anon need: SELECT only (operational log, RLS-restricted to admin)
--
--   security_events:
--     RLS: insert_service (INSERT), select_admin (SELECT)
--     Write path: record_security_event function / cron routes (service_role)
--     Anon need: SELECT only (RLS-restricted to admin)
--     Note: record_security_event has NO direct execute grants — it is called
--     only from within other SECURITY DEFINER functions.
--
-- This migration revokes INSERT, UPDATE, DELETE, TRIGGER, TRUNCATE, and
-- REFERENCES from anon on all 4 tables. SELECT is retained because RLS
-- policies on other tables may reference these tables via subqueries, and
-- revoking SELECT could break policy evaluation.
--
-- authenticated and service_role privileges are NOT changed (per scope).
-- RLS policies are NOT changed (per scope).
-- This migration is forward-only and additive.
-- ===========================================================================

-- property_ownership_transfers: anon retains SELECT only
revoke insert on public.property_ownership_transfers from anon;
revoke update on public.property_ownership_transfers from anon;
revoke delete on public.property_ownership_transfers from anon;
revoke trigger on public.property_ownership_transfers from anon;
revoke truncate on public.property_ownership_transfers from anon;
revoke references on public.property_ownership_transfers from anon;

-- retention_policies: anon retains SELECT only
revoke insert on public.retention_policies from anon;
revoke update on public.retention_policies from anon;
revoke delete on public.retention_policies from anon;
revoke trigger on public.retention_policies from anon;
revoke truncate on public.retention_policies from anon;
revoke references on public.retention_policies from anon;

-- retention_runs: anon retains SELECT only
revoke insert on public.retention_runs from anon;
revoke update on public.retention_runs from anon;
revoke delete on public.retention_runs from anon;
revoke trigger on public.retention_runs from anon;
revoke truncate on public.retention_runs from anon;
revoke references on public.retention_runs from anon;

-- security_events: anon retains SELECT only
-- INSERT is revoked because the intended ingestion path is via
-- record_security_event (SECURITY DEFINER) or service_role, not via
-- direct anon INSERT. The RLS insert_service policy already blocks anon
-- INSERT, so this is defense-in-depth.
revoke insert on public.security_events from anon;
revoke update on public.security_events from anon;
revoke delete on public.security_events from anon;
revoke trigger on public.security_events from anon;
revoke truncate on public.security_events from anon;
revoke references on public.security_events from anon;
