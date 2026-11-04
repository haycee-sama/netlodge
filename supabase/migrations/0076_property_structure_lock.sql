-- ===========================================================================
-- 0076_property_structure_lock.sql
-- ===========================================================================
-- Adds a structure_locked column to properties. When locked by a
-- verification officer, the landlord cannot add/remove floors or rooms
-- without requesting an unlock (due process).
--
-- This protects verified properties from having their structure changed
-- after verification — preventing the landlord from adding rooms that
-- weren't in the verified floor plan.
-- ===========================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS structure_locked boolean NOT NULL DEFAULT false;

-- Add a lock_reason column for audit trail
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS lock_reason text;

-- Grant UPDATE so verification officers can lock/unlock
GRANT UPDATE ON public.properties TO authenticated;

-- Add audit category for lock/unlock if not exists
DO $$ BEGIN
  ALTER TYPE public.audit_category ADD VALUE IF NOT EXISTS 'verification';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';
