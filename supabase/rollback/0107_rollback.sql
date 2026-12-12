-- ============================================================================
-- Rollback for 0107: Phase 6 fixups
-- ============================================================================
-- Reverses the three fixups. Note: this RESTORES the defective state, so only
-- run if you intend to re-apply 0103-0106 from scratch afterwards.
-- ============================================================================

BEGIN;

-- 1. Re-revoke authenticated EXECUTE on approve/reject (restores 0103-only state)
REVOKE EXECUTE ON FUNCTION public.approve_verification_case_atomic(uuid, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.reject_verification_case(uuid, verification_decision, text) FROM authenticated;

-- 2 + 3. The function bodies are recreated by re-running 0103-0106; rollback
--    here only reverses the grant changes. The corrected function definitions
--    remain (they are superset-correct), because restoring the buggy versions
--    would require re-running 0103-0106 forward anyway.

COMMIT;
