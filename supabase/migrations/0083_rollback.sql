-- ============================================================================
-- Phase 2 / Migration 0083 — ROLLBACK
-- ============================================================================
-- Reverses 0083_user_permissions_hardening.sql. Safe to run at any time
-- after 0083 was applied; only drops objects that 0083 created.
--
-- WARNING: dropping the revoked_* columns will lose any revocation history
-- captured since 0083 was applied. Run rollback only if 0083 was applied
-- in error or if a clean re-apply is planned.
-- ============================================================================

DROP FUNCTION IF EXISTS public.revoke_user_permission(uuid, text, text, text, uuid);

DROP INDEX IF EXISTS public.user_permissions_user_active_idx;
DROP INDEX IF EXISTS public.user_permissions_revoked_by_idx;

ALTER TABLE public.user_permissions
  DROP CONSTRAINT IF EXISTS user_permissions_revocation_consistency_check;

ALTER TABLE public.user_permissions
  DROP COLUMN IF EXISTS revocation_reason,
  DROP COLUMN IF EXISTS revoked_by,
  DROP COLUMN IF EXISTS revoked_at;
