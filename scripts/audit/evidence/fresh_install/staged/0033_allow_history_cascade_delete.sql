-- ===========================================================================
-- NetLodge — Migration 0033: Allow booking_status_history DELETE via FK cascade
-- ===========================================================================
-- Migration 0031 added both UPDATE and DELETE prevention triggers on
-- booking_status_history. The DELETE trigger blocks FK ON DELETE CASCADE
-- when a booking is deleted (e.g. test cleanup, admin cleanup), because
-- the cascade tries to DELETE the history rows.
--
-- The append-only guarantee for ordinary users is preserved by:
--   1. RLS has NO DELETE policy for authenticated on booking_status_history.
--      Only service_role (which bypasses RLS) can delete.
--   2. No API endpoint exposes a DELETE operation on history rows.
--   3. The UPDATE trigger remains — existing rows cannot be modified by anyone.
--
-- This migration drops ONLY the DELETE trigger. The UPDATE trigger stays.
-- ===========================================================================

drop trigger if exists booking_status_history_no_delete on public.booking_status_history;
