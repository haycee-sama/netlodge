-- ===========================================================================
-- 0078_drop_system_users.sql
-- ===========================================================================
-- The system_users table was created in migration 0063 but is never queried
-- by any API route or frontend page. It was intended for journal-posting
-- actor attribution but the journal posting RPCs were never wired up.
-- The table is empty and serves no purpose.
-- ===========================================================================

DROP TABLE IF EXISTS public.system_users CASCADE;

NOTIFY pgrst, 'reload schema';
