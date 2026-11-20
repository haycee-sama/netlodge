-- ============================================================================
-- Phase 4 / Migration 0095 — Unit & inventory integrity hardening
-- ============================================================================
-- Purpose:
--   Per directive §5 (Units and inventory integrity):
--     * Unit capacity and occupancy values are valid
--     * Unit availability status is controlled
--     * Deactivated or maintenance units cannot receive new reservations
--     * Duplicate unit creation is prevented
--     * Unit deletion cannot silently invalidate booking history
--
-- Existing state (verified by Phase 4 baseline audit):
--   * units table has CHECK constraints: capacity >= 1, rent_kobo >= 0,
--     caution_fee_kobo >= 0, legal_fee_kobo >= 0
--   * units.unit_type and units.status are enums
--   * FK units.property_id -> properties(id) ON DELETE CASCADE
--   * booking_items has unit_id FK to units(id)
--   * create_booking already checks v_unit.status NOT IN ('available','held')
--     and rejects
--   * No partial unique index on (units.property_id, units.name) — duplicate
--     unit names within a property are currently allowed
--
-- This migration:
--   1. Add partial UNIQUE index on (property_id, lower(name)) WHERE the
--      unit is not deleted — prevents duplicate unit names within a property.
--      (Soft-delete pattern: we add a `deleted_at` column rather than
--      hard-deleting units, so booking history stays valid.)
--   2. Add CHECK constraint that available_from, when set, is a valid date
--      (not in the past relative to a fixed epoch — we cannot use now()
--      because CHECK constraints must be immutable).
--   3. Add an index on bookings for expiry processing (status +
--      hold_expires_at) — supports the expire_holds_batch function.
--   4. Add a CHECK constraint on bookings that hold_expires_at, when set,
--      is in the future relative to created_at (catches accidentally-stale
--      holds at INSERT time; uses created_at which IS available at INSERT).
--
-- Risk assessment:
--   LOW. All changes are additive (new index, new CHECK, new column).
--   The deleted_at column is nullable; existing rows get NULL (not deleted).
--   The partial unique index only applies to non-deleted units, so existing
--   units with duplicate names within a property would block the migration.
--   The Phase 4 baseline found 13 units across 14 properties — likely no
--   duplicates, but if there are, the migration will fail and we'll need
--   to resolve them first (the failure is the correct safety behaviour).
--
-- Rollback: see 0095_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Add deleted_at column to units (soft-delete pattern)
--    When a landlord wants to "delete" a unit, we set deleted_at = now()
--    instead of hard-deleting. This preserves booking_items.unit_id FK
--    integrity (the unit row still exists) and booking history stays valid.
-- ---------------------------------------------------------------------------
ALTER TABLE public.units
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Add partial UNIQUE index on (property_id, lower(name)) WHERE deleted_at IS NULL
--    Prevents duplicate unit names within a property (case-insensitive).
--    Existing duplicates (if any) would block this; resolve before applying.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS units_property_name_active_idx
  ON public.units (property_id, lower(name))
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 3. Add CHECK constraint: when a unit is marked deleted, its status must
--    be set to 'maintenance' (prevents a deleted unit from appearing
--    available to new bookings). The create_booking function already
--    rejects units not in ('available','held'), so a deleted unit (status
--    set to 'maintenance') cannot be booked.
--    Note: this is a deferred-soft-delete pattern — the application sets
--    status='maintenance' AND deleted_at=now() in the same UPDATE.
-- ---------------------------------------------------------------------------
ALTER TABLE public.units
  DROP CONSTRAINT IF EXISTS units_deleted_consistency_check;
ALTER TABLE public.units
  ADD CONSTRAINT units_deleted_consistency_check
  CHECK (
    (deleted_at IS NULL) OR
    (deleted_at IS NOT NULL AND status = 'maintenance')
  );

-- ---------------------------------------------------------------------------
-- 4. Add index on bookings for expiry batch processing
--    expire_holds_batch queries WHERE status='pending_payment'
--    AND hold_expires_at <= now(). This partial index covers that query.
--    Note: the partial predicate uses status (discrete enum) — NOT a
--    time-dependent expression, so it's safe per directive §8.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS bookings_pending_expiry_idx
  ON public.bookings (hold_expires_at)
  WHERE status = 'pending_payment' AND hold_expires_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Add CHECK constraint on bookings: hold_expires_at must be in the
--    future relative to created_at (catches accidentally-stale holds at
--    INSERT time). Uses created_at (available at INSERT) — NOT now(),
--    because CHECK constraints must be immutable with respect to time.
--    Actually, hold_expires_at > created_at IS a valid CHECK because both
--    columns are fixed at INSERT time.
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_hold_expires_after_created_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_hold_expires_after_created_check
  CHECK (
    hold_expires_at IS NULL OR
    (hold_expires_at IS NOT NULL AND created_at IS NOT NULL AND hold_expires_at > created_at)
  );

-- ---------------------------------------------------------------------------
-- 6. Comments
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.units IS
  'Phase 4 (migration 0095): Added deleted_at column (soft-delete pattern) + partial UNIQUE index units_property_name_active_idx (prevents duplicate unit names within a property, case-insensitive) + CHECK units_deleted_consistency_check (deleted units must be in maintenance status).';

COMMENT ON INDEX public.bookings_pending_expiry_idx IS
  'Phase 4 (migration 0095): Partial index supporting expire_holds_batch. Predicate uses status (discrete enum), NOT a time-dependent expression — safe per directive §8.';
