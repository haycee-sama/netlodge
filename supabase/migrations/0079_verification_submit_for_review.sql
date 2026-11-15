-- ============================================================================
-- 0079_verification_submit_for_review.sql
--
-- Introduces a proper two-step verification submission flow:
--
--   BEFORE: POST /api/v1/verification/cases created a case with status='pending'
--   and submitted_at=now() immediately. The student's documents were uploaded
--   AFTER the case was already in the review queue — so an officer could pick
--   it up before all docs were attached, and there was no clear "I'm done
--   uploading, please review" action.
--
--   AFTER: POST creates the case with status='not_submitted' (a draft, no
--   submitted_at). The student uploads documents into the draft, then calls
--   the new `submit_verification_case(p_case_id)` RPC to atomically move
--   status: 'not_submitted' -> 'pending' and set submitted_at=now(). Only
--   the case owner can do this; transitions from other states are rejected.
--
-- Safe to re-run (idempotent — uses CREATE OR REPLACE).
-- ============================================================================

create or replace function public.submit_verification_case(p_case_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case  verification_cases%rowtype;
  v_actor uuid := public.self_profile_id();
begin
  if v_actor is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_case from verification_cases where id = p_case_id;
  if not found then
    raise exception 'Case not found' using errcode = 'P0002';
  end if;

  -- Ownership check — only the case's own entity may submit it.
  if v_case.entity_user_id is distinct from v_actor then
    raise exception 'Not your case' using errcode = '42501';
  end if;

  -- Only drafts (not_submitted) can be submitted. Already-submitted or
  -- terminal cases cannot be re-submitted through this path.
  if v_case.status <> 'not_submitted' then
    raise exception 'Case is not in a submittable state (current: %)', v_case.status
      using errcode = '55006';
  end if;

  -- Refuse to submit if no documents have been uploaded yet. This is the
  -- guardrail that makes the "Submit for review" button meaningful — it
  -- cannot be clicked until at least one document exists.
  if not exists (
    select 1 from verification_documents vd
    where vd.verification_case_id = p_case_id
  ) then
    raise exception 'Cannot submit a case with no uploaded documents'
      using errcode = '23502';
  end if;

  update verification_cases
  set status        = 'pending',
      submitted_at  = now(),
      updated_at    = now()
  where id = p_case_id;

  -- Trusted audit event — direct INSERT into audit_logs (matches the
  -- pattern used by resubmit_verification_case). We bypass log_audit_event
  -- because that RPC's auth.uid() check would reject non-user events when
  -- called from an authenticated session. The actor has already been
  -- verified inside this function via self_profile_id().
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity
  )
  values (
    'verification.submitted',
    v_actor,
    'verification_case',
    p_case_id,
    'info'
  );

  return p_case_id;
end;
$$;

-- Grant execute to authenticated users (RLS on verification_cases still
-- constrains which rows they can act on, and the ownership check inside the
-- function is the real guardrail).
grant execute on function public.submit_verification_case(uuid) to authenticated;
grant execute on function public.submit_verification_case(uuid) to service_role;
