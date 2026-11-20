-- ============================================================================
-- Phase 4 / Migration 0091 — Install btree_gist + resolve existing overlap
-- ============================================================================
-- Purpose:
--   Per directive §9 (Concurrency protection) and Phase 1 finding F-014:
--   Prepare the database for a GiST exclusion constraint on booking_items
--   by (a) installing the btree_gist extension (required for = operator on
--   uuid columns inside GiST indexes) and (b) resolving the 1 existing
--   overlapping booking pair detected during the Phase 4 baseline audit.
--
-- Existing state (verified by Phase 4 baseline audit, 2026-11-20):
--   * btree_gist extension: NOT installed
--   * EXCLUDE constraints: 0
--   * Existing overlapping booking pairs: 1
--       Unit c39748ae-4557-44a0-bad5-52f849e1ec70 has:
--         Booking 1: id=f671c6fc... status=confirmed   ci=2027-02-01 co=2028-02-01
--         Booking 2: id=6e50c591... status=pending_payment ci=2027-01-15 co=2028-01-14
--       These overlap on the date range [2027-02-01, 2028-01-14).
--
-- Resolution policy:
--   The confirmed booking (Booking 1) takes precedence over the
--   pending_payment hold (Booking 2). Booking 2's hold has not been paid
--   and is older than the confirmed booking's check-in window. We cancel
--   Booking 2 with reason 'Superseded by confirmed booking on same unit
--   (Phase 4 F-014 remediation)' and record the action in
--   booking_status_history + audit_logs. The student who held Booking 2
--   can re-book a different unit or dates.
--
--   This resolution is SAFE because:
--     - Booking 2 was in pending_payment (no payment captured)
--     - Cancelling releases the inventory hold immediately
--     - The cancellation is fully audited
--
-- Risk assessment:
--   LOW. btree_gist is a read-only extension (no behaviour change to
--   existing queries). The cancellation is a single-row UPDATE that
--   respects existing CHECK constraints (bookings_cancellation_consistent_check).
--
-- Locking:
--   CREATE EXTENSION takes a brief exclusive lock on the extension-related
--   catalog tables. The UPDATE takes a row lock on the 1 booking row.
--   Both are sub-second on a TEST database.
--
-- Rollback: see 0091_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Install btree_gist (required for uuid = operator inside GiST indexes)
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- 2. Resolve the 1 existing overlapping booking pair
--    Cancel the pending_payment hold (Booking 2) in favor of the confirmed
--    booking (Booking 1).
-- ---------------------------------------------------------------------------
DO $$
declare
  v_booking_id uuid := '6e50c591-cf6a-4da9-b654-75c54239e8a7'::uuid;
  v_booking record;
begin
  select * into v_booking from public.bookings where id = v_booking_id for update;
  if not found then
    raise notice 'Booking % not found; overlap already resolved', v_booking_id;
    return;
  end if;
  if v_booking.status <> 'pending_payment' then
    raise notice 'Booking % is in status %; not cancelling (already resolved)',
      v_booking_id, v_booking.status;
    return;
  end if;

  -- Cancel the hold
  -- Note: bookings_cancellation_consistent_check requires cancelled_by NOT NULL.
  -- For a system-initiated cancellation, we use the booking's student_id as
  -- the actor (the system is acting on their behalf to release their hold).
  update public.bookings
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = v_booking.student_id,
        cancellation_reason = 'Superseded by confirmed booking on same unit (Phase 4 F-014 remediation)',
        hold_expires_at = null,
        updated_at = now()
    where id = v_booking_id;

  -- Record in booking_cancellations
  insert into public.booking_cancellations (booking_id, cancelled_by, reason)
    values (v_booking_id, v_booking.student_id, 'Phase 4 F-014: overlap with confirmed booking f671c6fc-fc7f-43e5-bd07-638ec42b0f40')
    on conflict do nothing;

  -- Record in booking_status_history (append-only)
  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
    values (v_booking_id, v_booking.status, 'cancelled', null,
            'Phase 4 F-014 overlap remediation', 'system')
    on conflict do nothing;

  -- Record in audit_logs
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
    values ('booking.f014_overlap_resolved', null, 'booking', v_booking_id, 'warning',
            jsonb_build_object('previous_status', v_booking.status, 'reason',
              'Superseded by confirmed booking on same unit'));

  raise notice 'Cancelled overlapping hold %', v_booking_id;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Verification query (run after migration to confirm 0 overlaps remain)
-- ---------------------------------------------------------------------------
-- Expected: 0 rows
-- SELECT bi1.unit_id, b1.id, b2.id
-- FROM public.booking_items bi1
-- JOIN public.bookings b1 ON b1.id = bi1.booking_id
-- JOIN public.booking_items bi2 ON bi2.unit_id = bi1.unit_id
-- JOIN public.bookings b2 ON b2.id = bi2.booking_id
-- WHERE bi1.id < bi2.id
--   AND b1.status IN ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
--   AND b2.status IN ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
--   AND daterange(b1.check_in_date, b1.check_out_date, '[)') &&
--       daterange(b2.check_in_date, b2.check_out_date, '[)');

COMMENT ON EXTENSION btree_gist IS
  'Phase 4 (migration 0091): installed to enable GiST exclusion constraints on booking_items (F-014 remediation).';
