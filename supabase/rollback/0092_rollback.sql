-- ============================================================================
-- Phase 4 / Migration 0092 — ROLLBACK
-- ============================================================================
-- Reverses 0092. Drops the GiST exclusion constraint, the triggers, the
-- trigger functions, and the snapshot columns.
-- ============================================================================

-- 1. Drop the constraint
ALTER TABLE public.booking_items
  DROP CONSTRAINT IF EXISTS booking_items_no_overlap_active;

-- 2. Drop the triggers
DROP TRIGGER IF EXISTS booking_items_populate_snapshot ON public.booking_items;
DROP TRIGGER IF EXISTS bookings_sync_items_snapshot ON public.bookings;

-- 3. Drop the trigger functions
DROP FUNCTION IF EXISTS public.populate_booking_items_snapshot();
DROP FUNCTION IF EXISTS public.sync_booking_items_snapshot();

-- 4. Drop the snapshot columns
ALTER TABLE public.booking_items
  DROP COLUMN IF EXISTS check_in_date_snapshot,
  DROP COLUMN IF EXISTS check_out_date_snapshot,
  DROP COLUMN IF EXISTS status_snapshot;
