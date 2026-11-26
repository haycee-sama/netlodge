-- ============================================================================
-- Migration 0112: F-008 — properties.verification_status status model + sync
-- ============================================================================
-- Phase 9 Workstream B — Property verification data integrity
--
-- ROOT CAUSE (confirmed by audit):
--   properties.verification_status is a free-text nullable column with no
--   CHECK constraint, no default, no trigger, and no dependent function/view/
--   policy. Existing values: 10 rows = 'verified', 4 rows = NULL. The
--   authoritative verification workflow for properties flows through
--   verification_cases (entity_type='property'), but nothing syncs
--   verification_cases.status to properties.verification_status. The column
--   is written by an application path but unconstrained at the DB level.
--
-- REMEDIATION (staged per directive §4):
--   Stage 1 (audit): done — 10 'verified', 4 NULL, no duplicates.
--   Stage 2 (normalize): map NULL → 'not_submitted' so all rows have a known
--     state. Map 'verified' → 'approved' to align with the verification_status
--     enum used by verification_cases.
--   Stage 3 (enforce): add a CHECK constraint limiting values to the permitted
--     set: not_submitted, pending, under_review, approved, rejected,
--     resubmission_required. Add a default of 'not_submitted'.
--   Stage 4 (sync): add a trigger that updates properties.verification_status
--     when a verification_cases row (entity_type='property') transitions to
--     'approved' or 'rejected', so the column stays synchronized with the
--     authoritative workflow.
--   Stage 5 (verify): dependent functions — none reference the column
--     (confirmed). No view/policy/trigger depends on it.
--   Stage 6 (remove): the column is RETAINED (not dropped) because an
--     application path writes to it; dropping would break that path. It is
--     now constrained + synced.
--
-- NON-DESTRUCTIVE: normalizes existing values (NULL→not_submitted,
-- verified→approved), adds a CHECK + default + sync trigger. No data is
-- deleted. The normalization is idempotent (WHERE clauses guard each UPDATE).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Stage 2: Normalize existing values
-- ---------------------------------------------------------------------------
-- Map NULL → 'not_submitted' (no verification case has been submitted)
UPDATE public.properties
SET verification_status = 'not_submitted'
WHERE verification_status IS NULL;

-- Map 'verified' → 'approved' (align with verification_status enum)
UPDATE public.properties
SET verification_status = 'approved'
WHERE verification_status = 'verified';

-- Any other stray value → 'not_submitted' (defensive; audit found none)
UPDATE public.properties
SET verification_status = 'not_submitted'
WHERE verification_status NOT IN
  ('not_submitted','pending','under_review','approved','rejected','resubmission_required');

-- ---------------------------------------------------------------------------
-- Stage 3: Enforce — CHECK constraint + default
-- ---------------------------------------------------------------------------
ALTER TABLE public.properties
  ALTER COLUMN verification_status SET DEFAULT 'not_submitted';

ALTER TABLE public.properties
  ADD CONSTRAINT properties_verification_status_check
  CHECK (verification_status IN
    ('not_submitted','pending','under_review','approved','rejected','resubmission_required'));

-- ---------------------------------------------------------------------------
-- Stage 4: Sync trigger — mirror verification_cases decisions onto properties
-- ---------------------------------------------------------------------------
-- When a verification_cases row for a property transitions to 'approved' or
-- 'rejected'/'resubmission_required', update the property's verification_status
-- to match. This keeps the column synchronized with the authoritative workflow
-- without requiring application-layer changes.
CREATE OR REPLACE FUNCTION public.sync_property_verification_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
  -- Only act on property-type cases whose status changed to a decision state.
  if NEW.entity_type <> 'property' or NEW.entity_property_id is null then
    return NEW;
  end if;
  if NEW.status = OLD.status then
    return NEW;
  end if;

  if NEW.status = 'approved' then
    update public.properties
    set verification_status = 'approved', updated_at = now()
    where id = NEW.entity_property_id;
  elsif NEW.status in ('rejected','resubmission_required') then
    update public.properties
    set verification_status = NEW.status, updated_at = now()
    where id = NEW.entity_property_id;
  elsif NEW.status in ('pending','under_review') then
    update public.properties
    set verification_status = NEW.status, updated_at = now()
    where id = NEW.entity_property_id;
  end if;

  return NEW;
end;
$function$;

DROP TRIGGER IF EXISTS sync_property_verification_status ON public.verification_cases;
CREATE TRIGGER sync_property_verification_status
  AFTER UPDATE OF status ON public.verification_cases
  FOR EACH ROW EXECUTE FUNCTION public.sync_property_verification_status();

-- ---------------------------------------------------------------------------
-- Verification queries
-- ---------------------------------------------------------------------------
SELECT '0112: no NULL verification_status remaining' AS check,
       count(*) = 0 AS ok
FROM public.properties WHERE verification_status IS NULL;

SELECT '0112: all values in permitted set' AS check,
       count(*) = 0 AS ok
FROM public.properties
WHERE verification_status NOT IN
  ('not_submitted','pending','under_review','approved','rejected','resubmission_required');

SELECT '0112: CHECK constraint exists' AS check,
       EXISTS(SELECT 1 FROM pg_constraint WHERE conname='properties_verification_status_check') AS ok;

SELECT '0112: sync trigger exists' AS check,
       EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='sync_property_verification_status') AS ok;

SELECT '0112: value distribution after normalization' AS check,
       (select string_agg(verification_status || ':' || cnt::text, ', ')
        from (select verification_status, count(*) as cnt from public.properties group by verification_status) s) AS ok;

COMMIT;
