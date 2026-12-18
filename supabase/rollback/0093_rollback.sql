-- ============================================================================
-- Phase 4 / Migration 0093 — ROLLBACK
-- ============================================================================
-- Reverses 0093. Drops the transfer function, the audit table, the
-- immutability trigger, and the trigger function.
-- ============================================================================

-- 1. Drop the transfer function
DROP FUNCTION IF EXISTS public.transfer_property_ownership(uuid, uuid, uuid, numeric, text, text, uuid) CASCADE;

-- 2. Drop the immutability trigger + function
DROP TRIGGER IF EXISTS property_ownership_transfers_no_update ON public.property_ownership_transfers;
DROP FUNCTION IF EXISTS public.prevent_property_ownership_transfer_modification();

-- 3. Drop the RLS policies
DROP POLICY IF EXISTS property_ownership_transfers_select_participant_or_admin
  ON public.property_ownership_transfers;
DROP POLICY IF EXISTS property_ownership_transfers_all_service_role
  ON public.property_ownership_transfers;

-- 4. Drop the audit table (cascades indexes)
DROP TABLE IF EXISTS public.property_ownership_transfers;
