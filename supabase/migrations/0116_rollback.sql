-- ===========================================================================
-- NetLodge — Migration 0116 ROLLBACK: drop agent assignment transition RPC
-- ===========================================================================
-- Reverses 0116_agent_assignment_transition_rpc.sql by dropping the two
-- SECURITY DEFINER functions.
--
-- DATA SAFETY:
--   - The functions only ADDED capability; removing them removes that
--     capability. They performed no schema/data migration.
--   - Assignments they transitioned (pending -> approved | rejected) remain
--     in their new state. Reverting the status would require a separate,
--     explicitly-authorized data migration and is NOT done here.
--   - audit_logs rows they wrote are preserved (audit_logs is append-only:
--     triggers + REVOKE UPDATE,DELETE + FORCE RLS, migration 0105). They are
--     NOT touched by this rollback.
--   - Existing RLS policies were never modified by 0116, so there is nothing
--     to restore.
--
-- AFTER ROLLBACK: the agent accept/reject routes will return the original
--   silent-no-op behavior (HTTP 200, 0 rows updated) UNTIL 0116 is re-applied
--   or the routes are otherwise remediated. Re-applying 0116 restores the
--   fix with no data migration required.
-- ===========================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.accept_assignment(uuid);
DROP FUNCTION IF EXISTS public.reject_assignment(uuid, text);

-- Verify removal.
select
  '0116 rollback: accept_assignment dropped' as check,
  not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'accept_assignment'
  ) as ok;
select
  '0116 rollback: reject_assignment dropped' as check,
  not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'reject_assignment'
  ) as ok;

COMMIT;
