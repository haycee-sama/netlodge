-- ============================================================================
-- Rollback for 0113: Fix migration-defects discovered during fresh-install replay
-- ============================================================================
-- Since 0113 uses CREATE OR REPLACE FUNCTION (non-destructive), the rollback
-- simply drops the functions it created. On a fresh install, the functions
-- didn't exist before 0113 (0049/0080 were defective), so dropping them
-- returns to the pre-0113 state. On TEST, the functions existed (created by
-- prior partial application), so dropping them would remove functionality —
-- in that case, re-apply 0049/0080 (after fixing them) instead.
-- ============================================================================

BEGIN;

-- Note: We do NOT drop the 4 functions on TEST (they predate 0113 there).
-- This rollback is only safe on a fresh install where 0113 created them.
-- On TEST, skip this rollback or re-create the functions from 0049/0080.

DROP FUNCTION IF EXISTS public.has_prior_qualifying_booking(uuid, uuid);
DROP FUNCTION IF EXISTS public.can_access_booking(uuid, uuid);
DROP FUNCTION IF EXISTS public.can_access_conversation(uuid, uuid);
DROP FUNCTION IF EXISTS public.can_access_financial_record(uuid, uuid);
DROP FUNCTION IF EXISTS public.is_authorized_admin(uuid, text);

COMMIT;
