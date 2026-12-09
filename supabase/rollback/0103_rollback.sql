-- ============================================================================
-- Rollback for 0103: Verification decision history + reject fn + state machine
-- ============================================================================
-- Reverses 0103 in dependency-safe order:
--   1. Drop the new trigger + guard function on verification_cases.
--   2. Drop the immutability trigger + function on verification_decisions.
--   3. Drop reject_verification_case function.
--   4. Restore approve_verification_case_atomic to its pre-0103 body (without
--      the verification_decisions insert).
--
-- NON-DESTRUCTIVE: existing verification_decisions rows (if any) are preserved.
-- Existing verification_cases rows are untouched. Dropping the triggers only
-- removes future enforcement; it does not alter stored data.
-- ============================================================================

BEGIN;

-- 1. Status-transition guard on verification_cases
DROP TRIGGER IF EXISTS verification_cases_guard_status_transition ON public.verification_cases;
DROP FUNCTION IF EXISTS public.verification_cases_guard_status_transition();

-- 2. Immutability trigger on verification_decisions
DROP TRIGGER IF EXISTS verification_decisions_no_mutate ON public.verification_decisions;
DROP FUNCTION IF EXISTS public.verification_decisions_no_mutate();

-- 3. reject_verification_case function
DROP FUNCTION IF EXISTS public.reject_verification_case(uuid, verification_decision, text);

-- 4. Restore approve_verification_case_atomic to pre-0103 body (no decision row)
CREATE OR REPLACE FUNCTION public.approve_verification_case_atomic(
  p_case_id uuid, p_decision_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor     uuid;
  v_case      public.verification_cases;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_case from public.verification_cases where id = p_case_id for update;
  if not found then raise exception 'Verification case not found'; end if;
  if v_case.status <> 'under_review' then
    raise exception 'Case must be under review to approve';
  end if;

  update public.verification_cases
  set status = 'approved', decision_notes = p_decision_notes,
      reviewed_at = now(), reviewed_by = v_actor, updated_at = now()
  where id = p_case_id;

  update public.verification_documents
  set created_at = created_at
  where verification_case_id = p_case_id;

  if v_case.entity_type = 'student' and v_case.entity_user_id is not null then
    update public.student_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  elsif v_case.entity_type = 'landlord' and v_case.entity_user_id is not null then
    update public.landlord_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('verification.approved', v_actor, 'verification_case', p_case_id, 'info');
end;
$function$;
-- Restore pre-0103 grant state (matches migration 0060):
-- anon + public revoked, authenticated granted.
REVOKE ALL ON FUNCTION public.approve_verification_case_atomic(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_verification_case_atomic(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.approve_verification_case_atomic(uuid, text) TO authenticated;

COMMIT;
