-- ===========================================================================
-- 0054_officer_can_change_property_verification_status.sql
--
-- QA-Phase-6 critical fix: verification officers could not REJECT property
-- verification cases. The RPC `review_verification_case` (migration 0007)
-- correctly allows verification_officer to call it with p_action='reject',
-- and the RPC updates `properties.verification_status` to 'rejected' as
-- part of the rejection. However, the BEFORE UPDATE trigger
-- `properties_guard_sensitive_columns` (migration 0028/0029) blocked ANY
-- non-super_admin/non-service_role user from changing `verification_status`,
-- raising exception 'Only administrators can change verification_status'.
--
-- Fix: loosen the `guard_property_sensitive_columns` trigger function to
-- allow `verification_officer` to change `verification_status` (via the
-- review_verification_case RPC). RLS on `properties` (migration 0003
-- line 151-153) only allows landlords to UPDATE their own properties —
-- verification_officer has NO UPDATE policy on `properties`, so they
-- cannot directly PATCH the column via PostgREST. The only path is
-- through the `review_verification_case` RPC, which runs as SECURITY
-- DEFINER (bypasses RLS) and has its own internal authorization check.
--
-- The price_from_kobo and landlord_id protections remain for officers.
--
-- NOTE: This migration originally targeted `protect_property_sensitive_columns`
-- (an orphaned function not attached to any trigger). That was a mistake —
-- the ACTUAL trigger calls `guard_property_sensitive_columns`. This file
-- is corrected to target the right function. The orphaned
-- protect_property_sensitive_columns function is dropped in migration 0055.
-- ===========================================================================

create or replace function public.guard_property_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- super_admin (via JWT) and service_role bypass all checks.
  if public.has_role(auth.uid(), 'super_admin'::public.user_role)
     or current_user = 'service_role' then
    return new;
  end if;

  -- verification_officer: allowed to change verification_status ONLY
  -- (via the review_verification_case RPC). Still blocked from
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

-- Drop the orphaned function from the original (buggy) version of this migration.
drop function if exists public.protect_property_sensitive_columns() cascade;

-- Audit log
insert into public.audit_logs (
  actor_id, actor_email, actor_role, category, action,
  resource_type, resource_id, summary, severity
) values (
  null,
  'system@netlodge',
  'super_admin'::public.user_role,
  'security'::public.audit_category,
  'migration.applied',
  'migration',
  '0054_officer_can_change_property_verification_status.sql',
  'QA-Phase-6 fix: loosen guard_property_sensitive_columns trigger to allow verification_officer to change properties.verification_status (via the review_verification_case RPC). RLS still blocks direct PATCH by officers. Corrected from original which targeted orphaned protect_property_sensitive_columns.',
  'warning'::public.audit_severity
);
