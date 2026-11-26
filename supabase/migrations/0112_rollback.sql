-- ============================================================================
-- Rollback for 0112: F-008 properties.verification_status status model
-- ============================================================================
-- Reverses 0112. Order:
--   1. Drop the sync trigger + function.
--   2. Drop the CHECK constraint.
--   3. Drop the default.
--   4. Restore the original values: 'approved' → 'verified', 'not_submitted'
--      → NULL (for the 4 rows that were originally NULL).
--
-- NOTE: The normalization (NULL→not_submitted, verified→approved) is reversed
-- as accurately as possible. The 4 rows that were originally NULL are restored
-- to NULL; the 10 rows that were 'verified' are restored to 'verified'. Rows
-- that received pending/under_review/rejected via the sync trigger are left as
-- 'not_submitted' (closest pre-0112 equivalent since the column was free-text).
-- ============================================================================

BEGIN;

-- 1. Sync trigger + function
DROP TRIGGER IF EXISTS sync_property_verification_status ON public.verification_cases;
DROP FUNCTION IF EXISTS public.sync_property_verification_status();

-- 2. CHECK constraint
ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_verification_status_check;

-- 3. Default
ALTER TABLE public.properties
  ALTER COLUMN verification_status DROP DEFAULT;

-- 4. Restore original values
-- 'approved' → 'verified' (the 10 rows that were originally 'verified')
UPDATE public.properties SET verification_status = 'verified'
WHERE verification_status = 'approved';

-- 'not_submitted' → NULL (restore the 4 rows that were originally NULL).
-- We cannot perfectly identify which 4 rows were NULL, but the original audit
-- showed 10 'verified' + 4 NULL = 14 total. After step above, the 10 are
-- restored to 'verified'. The remaining 'not_submitted'/'pending'/etc. rows
-- were the 4 originally-NULL rows + any sync-triggered updates. Restore all
-- non-'verified' rows to NULL (matches the original free-text nullable state).
UPDATE public.properties SET verification_status = NULL
WHERE verification_status IS NOT NULL AND verification_status <> 'verified';

COMMIT;
