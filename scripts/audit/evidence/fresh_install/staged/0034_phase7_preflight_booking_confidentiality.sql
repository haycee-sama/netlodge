-- ===========================================================================
-- NetLodge — Migration 0034: Phase 7 preflight — fix booking confidentiality
-- ===========================================================================
-- CRITICAL security remediation. Phase 7 preflight audit found that anon
-- users can read booking records (including student_id, reference, status,
-- cost breakdowns, status history) for any booking on a published property.
--
-- Root cause: migration 0031 created `*_select_published_anon` SELECT
-- policies on 4 booking tables (bookings, booking_items,
-- booking_cost_breakdowns, booking_status_history) that expose ALL booking
-- data when the associated property has status='published'. The intent was
-- to allow public discovery of property listings (Phase 5.7), but bookings
-- are PRIVATE financial records — they must never be publicly readable,
-- regardless of the property's publication status.
--
-- Additionally, migration 0031 granted anon INSERT/UPDATE/DELETE/TRIGGER/
-- TRUNCATE/REFERENCES on all 8 booking tables. While RLS has no
-- INSERT/UPDATE/DELETE policies for anon (so writes are blocked by RLS),
-- the grants are unnecessary and a defense-in-depth failure.
--
-- This migration:
--   1. DROPs the 4 `*_select_published_anon` policies.
--   2. REVOKEs ALL privileges from anon on all 8 booking tables + the
--      booking_reference_seq sequence.
--   3. REVOKEs INSERT/UPDATE/DELETE/TRIGGER/TRUNCATE from authenticated on
--      all 8 booking tables (defence-in-depth — writes go through SECURITY
--      DEFINER RPCs only; authenticated retains SELECT only).
--
-- After this migration:
--   - anon: NO access to any booking table.
--   - authenticated: SELECT only (RLS-gated); writes via RPCs.
--   - service_role: all privileges (trusted server-side path).
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. DROP anon SELECT policies on booking tables
-- ---------------------------------------------------------------------------
drop policy if exists bookings_select_published_anon on public.bookings;
drop policy if exists booking_items_select_published_anon on public.booking_items;
drop policy if exists booking_cost_select_published_anon on public.booking_cost_breakdowns;
drop policy if exists booking_history_select_published_anon on public.booking_status_history;

-- ---------------------------------------------------------------------------
-- 2. REVOKE all privileges from anon on all booking tables + sequence
-- ---------------------------------------------------------------------------
revoke all on
  public.bookings,
  public.booking_items,
  public.booking_cost_breakdowns,
  public.booking_status_history,
  public.booking_cancellations,
  public.booking_checkins,
  public.booking_checkouts,
  public.booking_idempotency_keys
  from anon;

revoke all on sequence public.booking_reference_seq from anon;

-- ---------------------------------------------------------------------------
-- 3. REVOKE INSERT/UPDATE/DELETE/TRIGGER/TRUNCATE from authenticated
--    (defence-in-depth — writes go through SECURITY DEFINER RPCs only)
-- ---------------------------------------------------------------------------
revoke insert, update, delete, trigger, truncate on
  public.bookings,
  public.booking_items,
  public.booking_cost_breakdowns,
  public.booking_status_history,
  public.booking_cancellations,
  public.booking_checkins,
  public.booking_checkouts,
  public.booking_idempotency_keys
  from authenticated;

-- authenticated retains SELECT (RLS-gated) on all booking tables.
-- service_role retains all privileges (trusted server-side path).

-- ===========================================================================
-- End of migration 0034
-- ===========================================================================
