-- Migration 0053: Fix missing GRANT SELECT on properties to anon
--
-- ROOT CAUSE of Bug 2 (property edit page crash):
-- The anon role did NOT have SELECT permission on the properties table.
-- Only 'authenticated' had SELECT. The anon role had INSERT/UPDATE/DELETE
-- but NOT SELECT.
--
-- This caused fetchLandlordProperty() to fail with:
--   "permission denied for table properties"
--   Error code: 42501
--
-- The client-side Supabase client uses the anon key for initial requests.
-- Even authenticated requests go through the anon role first (with RLS
-- enforcing the actual access control). Without SELECT grant, no query
-- on properties works from the client — including property edit, property
-- list, property detail, and search.
--
-- Fix: GRANT SELECT ON public.properties TO anon
-- RLS still enforces row-level access (only verified+approved properties
-- are visible to anon; landlords see only their own).
--
-- Applied manually to production + test databases.
-- This migration documents the fix for future reference.

GRANT SELECT ON public.properties TO anon;

-- Also ensure authenticated has SELECT (it already did, but be explicit)
GRANT SELECT ON public.properties TO authenticated;

-- Verify the grant
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE table_schema='public' AND table_name='properties'
    AND grantee='anon' AND privilege_type='SELECT'
  ) THEN
    RAISE NOTICE 'WARNING: anon still does not have SELECT on properties';
  ELSE
    RAISE NOTICE 'OK: anon has SELECT on properties';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
