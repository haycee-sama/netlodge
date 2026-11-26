-- ============================================================================
-- Phase 4 / Migration 0092 — F-014 GiST exclusion constraint on booking_items
-- ============================================================================
-- Purpose:
--   Per directive §9 (Concurrency protection) and Phase 1 finding F-014.
--   Add a database-level EXCLUDE USING gist constraint that prevents two
--   active bookings from reserving the same unit for overlapping date
--   ranges. This is the concurrency-safe backstop that closes the TOCTOU
--   race in create_booking's SELECT-count-then-INSERT overlap check.
--
-- Design:
--   The bookings table holds (check_in_date, check_out_date, status) but
--   does NOT hold unit_id — unit_id lives on booking_items (a booking can
--   have multiple units). PostgreSQL exclusion constraints operate on
--   columns of a single table, so the constraint must live on booking_items.
--
--   We add three snapshot columns to booking_items:
--     check_in_date_snapshot   date  -- copied from bookings.check_in_date
--     check_out_date_snapshot  date  -- copied from bookings.check_out_date
--     status_snapshot          booking_status  -- copied from bookings.status
--
--   A trigger keeps them in sync on INSERT and on booking status change.
--   The create_booking function is updated (migration 0094) to populate
--   these columns directly at INSERT time so the exclusion fires
--   immediately (before the trigger runs).
--
--   The exclusion constraint:
--     EXCLUDE USING gist (
--       unit_id WITH =,
--       daterange(check_in_date_snapshot, check_out_date_snapshot, '[)') WITH &&
--     ) WHERE (status_snapshot IN ('draft','pending_payment','payment_processing',
--                                  'confirmed','checked_in','occupied'))
--
--   The WHERE clause is a partial exclusion — only active statuses reserve
--   inventory. Cancelled/expired/checked_out/completed bookings do NOT
--   participate, so a new booking CAN be created for dates that overlap a
--   cancelled booking (correct behaviour).
--
--   IMPORTANT: The directive §8 says "Do not use a time-dependent partial-
--   index predicate such as expires_at > now()". This constraint does NOT
--   use a time-dependent predicate — it uses status_snapshot, which is a
--   discrete enum value changed only by explicit DB transactions
--   (cancel_booking, expire_hold, landlord_check_in/out). The predicate
--   is therefore immutable with respect to wall-clock time.
--
-- Locking implications:
--   ADD CONSTRAINT ... EXCLUDE requires an ACCESS EXCLUSIVE lock on
--   booking_items for the duration of the index build. PostgreSQL does NOT
--   support ADD CONSTRAINT CONCURRENTLY for exclusion constraints. On the
--   TEST database (10 booking_items rows) this is sub-second. On PROD the
--   lock window must be planned (estimated < 5 seconds for a few thousand
--   rows); schedule during a low-traffic window.
--
-- Risk assessment:
--   MEDIUM. The constraint is additive (no existing data modified beyond
--   the snapshot column backfill). If any existing booking_items row
--   violates the constraint after backfill, the ADD CONSTRAINT will fail
--   and the migration rolls back. Migration 0091 already resolved the 1
--   known overlap.
--
-- Rollback: see 0092_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Add snapshot columns to booking_items
-- ---------------------------------------------------------------------------
ALTER TABLE public.booking_items
  ADD COLUMN IF NOT EXISTS check_in_date_snapshot date,
  ADD COLUMN IF NOT EXISTS check_out_date_snapshot date,
  ADD COLUMN IF NOT EXISTS status_snapshot booking_status;

-- ---------------------------------------------------------------------------
-- 2. Backfill snapshot columns from parent bookings
-- ---------------------------------------------------------------------------
UPDATE public.booking_items bi
  SET check_in_date_snapshot = b.check_in_date,
      check_out_date_snapshot = b.check_out_date,
      status_snapshot = b.status
  FROM public.bookings b
  WHERE b.id = bi.booking_id
    AND (bi.check_in_date_snapshot IS DISTINCT FROM b.check_in_date
         OR bi.check_out_date_snapshot IS DISTINCT FROM b.check_out_date
         OR bi.status_snapshot IS DISTINCT FROM b.status);

-- ---------------------------------------------------------------------------
-- 3. Add a trigger to keep snapshot columns in sync on booking status change
--    (covers cancel_booking, expire_hold, landlord_check_in/out,
--    process_verified_payment — all UPDATE bookings.status)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_booking_items_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'auth'
AS $function$
begin
  -- When a booking's status or dates change, propagate to booking_items
  -- snapshot columns so the GiST exclusion constraint stays accurate.
  IF TG_OP = 'UPDATE' THEN
    IF NEW.check_in_date IS DISTINCT FROM OLD.check_in_date
       OR NEW.check_out_date IS DISTINCT FROM OLD.check_out_date
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      UPDATE public.booking_items
        SET check_in_date_snapshot = NEW.check_in_date,
            check_out_date_snapshot = NEW.check_out_date,
            status_snapshot = NEW.status
        WHERE booking_id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
end;
$function$;

DROP TRIGGER IF EXISTS bookings_sync_items_snapshot ON public.bookings;
CREATE TRIGGER bookings_sync_items_snapshot
  AFTER UPDATE OF check_in_date, check_out_date, status
  ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_booking_items_snapshot();

-- ---------------------------------------------------------------------------
-- 4. Add a trigger on booking_items INSERT to populate snapshot from parent
--    (covers the case where create_booking inserts booking_items without
--    explicitly setting the snapshot columns — migration 0094 will update
--    create_booking to set them directly, but this trigger is the safety net)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.populate_booking_items_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_booking public.bookings;
begin
  -- If snapshot columns are NULL, populate them from the parent booking.
  IF NEW.check_in_date_snapshot IS NULL
     OR NEW.check_out_date_snapshot IS NULL
     OR NEW.status_snapshot IS NULL THEN
    SELECT * INTO v_booking FROM public.bookings WHERE id = NEW.booking_id;
    IF NOT found THEN
      raise exception 'Cannot insert booking_items: parent booking % not found', NEW.booking_id;
    END IF;
    NEW.check_in_date_snapshot := v_booking.check_in_date;
    NEW.check_out_date_snapshot := v_booking.check_out_date;
    NEW.status_snapshot := v_booking.status;
  END IF;
  RETURN NEW;
end;
$function$;

DROP TRIGGER IF EXISTS booking_items_populate_snapshot ON public.booking_items;
CREATE TRIGGER booking_items_populate_snapshot
  BEFORE INSERT
  ON public.booking_items
  FOR EACH ROW
  EXECUTE FUNCTION public.populate_booking_items_snapshot();

-- ---------------------------------------------------------------------------
-- 5. Add the GiST exclusion constraint (the F-014 fix)
--    This is the concurrency-safe backstop. Two concurrent INSERTs that
--    would create overlapping active reservations will conflict at the
--    index level; the second transaction blocks until the first commits,
--    then fails with an exclusion_violation.
-- ---------------------------------------------------------------------------
ALTER TABLE public.booking_items
  ADD CONSTRAINT booking_items_no_overlap_active
  EXCLUDE USING gist (
    unit_id WITH =,
    daterange(check_in_date_snapshot, check_out_date_snapshot, '[)') WITH &&
  ) WHERE (status_snapshot IN (
    'draft', 'pending_payment', 'payment_processing',
    'confirmed', 'checked_in', 'occupied'
  ));

-- ---------------------------------------------------------------------------
-- 6. Grant EXECUTE on the new trigger functions (match existing trigger
--    function grants — these are invoked by the trigger system, not by
--    application code; revoke from anon/PUBLIC per Phase 3 least-privilege)
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.sync_booking_items_snapshot() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.populate_booking_items_snapshot() FROM anon, PUBLIC;

-- ---------------------------------------------------------------------------
-- 7. Comments
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.booking_items IS
  'Phase 4 (migration 0092): Added check_in_date_snapshot, check_out_date_snapshot, status_snapshot columns + GiST EXCLUDE constraint booking_items_no_overlap_active (F-014 remediation). The constraint prevents two active bookings from reserving the same unit for overlapping date ranges at the database level — closes the TOCTOU race in create_booking.';

COMMENT ON CONSTRAINT booking_items_no_overlap_active ON public.booking_items IS
  'Phase 4 F-014 fix: GiST exclusion prevents overlapping active reservations on the same unit. Active statuses: draft, pending_payment, payment_processing, confirmed, checked_in, occupied. Cancelled/expired/completed bookings do NOT participate (correct — they release inventory).';
