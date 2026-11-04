-- Migration 0052: Backfill profile_completed for landlords who finished onboarding
-- Bug 1 fix: Landlords with properties or bank accounts have clearly completed onboarding.
-- Their profile_completed flag may be false/NULL due to a missing update during their
-- initial onboarding flow (before the flag was enforced by the middleware).

UPDATE profiles
SET profile_completed = true, updated_at = now()
WHERE profile_completed IS DISTINCT FROM true
  AND id IN (
    SELECT DISTINCT p.id FROM profiles p
    JOIN user_roles ur ON ur.user_id = p.id AND ur.role = 'landlord'
    WHERE EXISTS (SELECT 1 FROM properties WHERE landlord_id = p.id)
       OR EXISTS (SELECT 1 FROM landlord_bank_accounts WHERE user_id = p.id)
  );

-- Verify the fix
SELECT 'Backfilled landlords:' as info, count(*) as count
FROM profiles
WHERE profile_completed = true
  AND id IN (SELECT user_id FROM user_roles WHERE role = 'landlord');

NOTIFY pgrst, 'reload schema';
