-- ===========================================================================
-- 0054_officer_can_change_property_verification_status.sql
--
-- QA-Phase-6 critical fix: verification officers could not REJECT property
-- verification cases. The RPC `review_verification_case` (migration 0007)
-- correctly allows verification_officer to call it with p_action='reject',
-- and the RPC updates `properties.verification_status` to 'rejected' as
-- part of the rejection. However, the BEFORE UPDATE trigger
-- `protect_property_sensitive_columns` (migration 0028, F-11 pen-test fix)
-- blocks ANY non-super_admin user from changing `verification_status`,
-- raising exception 'Only administrators can change verification_status'.
--
-- This blocked the reject path specifically when the case entity_type was
-- 'property'. Approve on student/landlord KYC cases worked because those
-- don't touch the properties table. Approve on property cases would have
-- hit the same trigger, but the QA test exercised approve on a non-property
-- case and reject on a property case, making it look like approve worked
-- and reject didn't.
--
-- Fix: loosen the trigger to allow BOTH super_admin AND verification_officer
-- to change `verification_status`. This is safe because:
--   1. RLS on `properties` (migration 0003 line 151-153) only allows
--      landlords to UPDATE their own properties. verification_officer has
--      NO UPDATE policy on `properties`, so they cannot directly PATCH
--      the column via PostgREST.
--   2. The only path for a verification_officer to change
--      `verification_status` is through the `review_verification_case`
--      RPC, which runs as SECURITY DEFINER (bypasses RLS) and has its
--      own internal authorization check (line 31 of migration 0007:
--      "Only verification_officer or super_admin can call").
--   3. The original F-11 vulnerability (landlords self-verifying via
--      direct PATCH) remains closed — landlords are not verification_officer.
--
-- The price_from_kobo and landlord_id protections (F-12, F-13) remain
-- super_admin-only — officers have no legitimate reason to change those.
-- ===========================================================================

create or replace function public.protect_property_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- super_admin bypasses all checks.
  if public.has_role(auth.uid(), 'super_admin'::public.user_role) then
    return new;
  end if;

  -- verification_officer: allowed to change verification_status ONLY
  -- (via the review_verification_case RPC). Still blocked from changing
  -- price_from_kobo and landlord_id.
  if public.has_role(auth.uid(), 'verification_officer'::public.user_role) then
    if new.price_from_kobo is distinct from old.price_from_kobo then
      raise exception 'Only administrators can change price_from_kobo';
    end if;
    if new.landlord_id is distinct from old.landlord_id then
      raise exception 'Only administrators can change landlord_id (property ownership transfer requires admin action)';
    end if;
    return new;
  end if;

  -- Any other role (landlord, student, manager, agent, anon): blocked
  -- from changing all three sensitive columns.
  if new.verification_status is distinct from old.verification_status then
    raise exception 'Only administrators can change verification_status';
  end if;
  if new.price_from_kobo is distinct from old.price_from_kobo then
    raise exception 'Only administrators can change price_from_kobo';
  end if;
  if new.landlord_id is distinct from old.landlord_id then
    raise exception 'Only administrators can change landlord_id (property ownership transfer requires admin action)';
  end if;
  return new;
end;
$$;

-- The trigger itself was already created in migration 0028. We only need
-- to replace the function body (CREATE OR REPLACE FUNCTION updates the
-- body in place; the trigger continues to fire).

-- Record the migration in the audit log.
insert into public.audit_logs (
  actor_id, actor_email, actor_role, category, action,
  resource_type, resource_id, summary, severity
) values (
  '00000000-0000-0000-0000-000000000000'::uuid,
  'system@netlodge',
  'super_admin'::public.user_role,
  'security'::public.audit_category,
  'migration.applied',
  'migration',
  '0054_officer_can_change_property_verification_status.sql',
  'QA-Phase-6 fix: loosen protect_property_sensitive_columns trigger to allow verification_officer to change properties.verification_status (via the review_verification_case RPC). RLS still blocks direct PATCH by officers. F-12/F-13 price/landlord_id protections remain super_admin-only.',
  'warning'::public.audit_severity
);
