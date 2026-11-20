-- ============================================================================
-- Phase 4 / Migration 0095 — ROLLBACK
-- ============================================================================
-- Reverses 0095. Drops the new index, CHECK constraints, partial unique
-- index, and the deleted_at column.
-- ============================================================================

-- 1. Drop the bookings CHECK constraint
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_hold_expires_after_created_check;

-- 2. Drop the bookings expiry index
DROP INDEX IF EXISTS public.bookings_pending_expiry_idx;

-- 3. Drop the units CHECK constraint
ALTER TABLE public.units
  DROP CONSTRAINT IF EXISTS units_deleted_consistency_check;

-- 4. Drop the units partial unique index
DROP INDEX IF EXISTS public.units_property_name_active_idx;

-- 5. Drop the deleted_at column (data loss: any soft-delete timestamps
--    are discarded on rollback — acceptable since rollback means we're
--    reverting the soft-delete pattern entirely)
ALTER TABLE public.units
  DROP COLUMN IF EXISTS deleted_at;
