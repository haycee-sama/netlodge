-- ===========================================================================
-- NetLodge — Migration 0067: Fix booking_status_history changed_by NOT NULL
-- ===========================================================================
-- Bug found during Phase 1 pipeline testing: process_verified_payment RPC
-- inserts into booking_status_history with changed_by=NULL for system-
-- initiated transitions (payment verification via webhook). The column has
-- a NOT NULL constraint which causes the INSERT to fail.
--
-- System-initiated transitions (payment verified, hold expired, etc.) don't
-- have a human actor. The `source` column already distinguishes 'system'
-- from 'student_api'/'landlord_api'/'rpc'. Making changed_by nullable is
-- the correct fix — it allows system transitions while preserving the
-- requirement that human-initiated transitions record who made the change.
-- ===========================================================================

alter table public.booking_status_history alter column changed_by drop not null;

-- Done.
