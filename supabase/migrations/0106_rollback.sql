-- ============================================================================
-- Rollback for 0106: retention framework
-- ============================================================================
-- Reverses 0106. Order:
--   1. Drop run_retention_dry_run function + retention_runs_no_mutate trigger fn.
--   2. Drop retention_runs table (cascades its append-only trigger + indexes).
--   3. Drop retention_policies table.
--   4. Drop the three enums.
--   5. Remove the two compliance permissions + their role grants.
--
-- NON-DESTRUCTIVE NOTE: dropping the tables deletes the seeded policy rows
-- and any retention_runs history. These are framework-only (no real retention
-- data has been recorded), so a clean rollback in TEST is acceptable.
-- ============================================================================

BEGIN;

-- 1. Functions
DROP FUNCTION IF EXISTS public.run_retention_dry_run(uuid);
DROP FUNCTION IF EXISTS public.retention_runs_no_mutate();

-- 2 + 3. Tables (cascade triggers + indexes + RLS policies)
DROP TABLE IF EXISTS public.retention_runs;
DROP TABLE IF EXISTS public.retention_policies;

-- 4. Enums
DROP TYPE IF EXISTS public.retention_run_status;
DROP TYPE IF EXISTS public.retention_run_mode;
DROP TYPE IF EXISTS public.retention_action;

-- 5. Permissions + role grants
DELETE FROM public.role_permissions
WHERE permission_id IN (
  SELECT id FROM public.permissions
  WHERE code IN ('admin.compliance.read','admin.compliance.manage')
);

DELETE FROM public.permissions
WHERE code IN ('admin.compliance.read','admin.compliance.manage');

COMMIT;
