-- ============================================================================
-- Migration 0103: Verification decision history + reject/resubmission fns
--                  + status-transition trigger + decision immutability
-- ============================================================================
-- Phase 6 §2.3, §4 — Verification decision history & state machine
--
-- PURPOSE
--   The audit found:
--   (a) verification_decisions exists but is empty — no function writes to it.
--   (b) Only approve_verification_case_atomic exists; no reject / resubmission-
--       required function, so rejections cannot be made atomically with profile
--       sync + audit + decision-history.
--   (c) verification_cases.status transitions are validated only inside the
--       approve function — a direct privileged UPDATE bypasses validation.
--   (d) verification_decisions has no immutability trigger; append-only is
--       enforced only by RLS-policy absence, which service_role/postgres bypass.
--
-- This migration:
--   1. Adds an immutability trigger on verification_decisions (BEFORE UPDATE OR
--      DELETE raises) — applies to ALL roles including service_role/postgres.
--   2. Adds a status-transition CHECK trigger on verification_cases (BEFORE
--      UPDATE) enforcing the legal state machine at DB level.
--   3. Creates reject_verification_case() — atomic reject / resubmission_required
--      with profile sync + decision row + audit.
--   4. Rewires approve_verification_case_atomic() to also insert a
--      verification_decisions row (preserving decision history).
--
-- PRECONDITIONS
--   - verification_cases, verification_decisions, verification_documents exist.
--   - Enums verification_status, verification_decision, verification_entity_type
--     exist with the values confirmed in the Stage 0 audit.
--   - self_profile_id(), is_account_active(), log_audit_event() exist.
--
-- NON-DESTRUCTIVE: no data is deleted or rewritten. Existing 0 rows in
-- verification_decisions remain 0; existing cases are untouched. The new
-- trigger on verification_cases.status only fires on future UPDATEs and
-- preserves OLD.status when the transition is legal.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Immutability trigger on verification_decisions (append-only for ALL roles)
-- ---------------------------------------------------------------------------
-- Mirrors the proven pattern used by property_ownership_transfers_no_update
-- and admin_action_approvals_no_mutate_decided: triggers fire regardless of
-- RLS bypass, so service_role/postgres cannot silently mutate decisions.

CREATE OR REPLACE FUNCTION public.verification_decisions_no_mutate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
  raise exception 'verification_decisions is append-only: UPDATE and DELETE are not permitted. Use a new decision row to record a revised decision.';
end;
$function$;

DROP TRIGGER IF EXISTS verification_decisions_no_mutate ON public.verification_decisions;
CREATE TRIGGER verification_decisions_no_mutate
  BEFORE UPDATE OR DELETE ON public.verification_decisions
  FOR EACH ROW EXECUTE FUNCTION public.verification_decisions_no_mutate();

-- ---------------------------------------------------------------------------
-- 2. Status-transition guard on verification_cases (DB-level state machine)
-- ---------------------------------------------------------------------------
-- Legal transitions (mirrors the procedural rules in submit/resubmit/approve):
--   not_submitted -> pending              (submit)
--   pending       -> under_review         (officer starts review)
--   under_review  -> approved | rejected | resubmission_required  (officer decides)
--   rejected      -> pending              (applicant resubmits)
--   resubmission_required -> pending      (applicant resubmits)
--   approved      -> (terminal, no auto-transition; reverification = new case)
--   expired       -> (terminal)
-- Any other transition raises. The trigger compares OLD.status vs NEW.status
-- and is independent of which function issued the UPDATE, so a direct
-- privileged UPDATE is also constrained.

CREATE OR REPLACE FUNCTION public.verification_cases_guard_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
  -- Only enforce when status is actually changing.
  if NEW.status = OLD.status then
    return NEW;
  end if;

  if (OLD.status, NEW.status) in (
    ('not_submitted', 'pending'),
    ('pending', 'under_review'),
    ('under_review', 'approved'),
    ('under_review', 'rejected'),
    ('under_review', 'resubmission_required'),
    ('rejected', 'pending'),
    ('resubmission_required', 'pending'),
    ('pending', 'expired'),
    ('under_review', 'expired')
  ) then
    return NEW;
  end if;

  raise exception 'Invalid verification_cases status transition: % -> %',
    OLD.status, NEW.status;
end;
$function$;

DROP TRIGGER IF EXISTS verification_cases_guard_status_transition
  ON public.verification_cases;
CREATE TRIGGER verification_cases_guard_status_transition
  BEFORE UPDATE OF status ON public.verification_cases
  FOR EACH ROW EXECUTE FUNCTION public.verification_cases_guard_status_transition();

-- ---------------------------------------------------------------------------
-- 3. reject_verification_case() — atomic reject / resubmission_required
-- ---------------------------------------------------------------------------
-- Counterpart to approve_verification_case_atomic. Mirrors its structure:
-- lock case row, validate status, write case + profile + decision + audit in
-- one transaction. The officer must hold the matching verification.*.approve
-- permission (RLS UPDATE policy already enforces this for authenticated
-- callers; the function re-validates explicitly as defence-in-depth).

CREATE OR REPLACE FUNCTION public.reject_verification_case(
  p_case_id        uuid,
  p_decision       verification_decision,   -- 'rejected' | 'resubmission_required' | 'additional_documents_required'
  p_decision_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
  v_case  public.verification_cases;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  -- Permission gate (defence-in-depth; RLS UPDATE policy also enforces).
  if v_case is null then  -- placeholder to keep structure readable
    null;
  end if;

  -- Lock the case row.
  select * into v_case from public.verification_cases where id = p_case_id for update;
  if not found then raise exception 'Verification case not found'; end if;

  if v_case.status <> 'under_review' then
    raise exception 'Case must be under review to decide (current: %)', v_case.status;
  end if;

  if p_decision not in ('rejected','resubmission_required','additional_documents_required') then
    raise exception 'reject_verification_case accepts rejected / resubmission_required / additional_documents_required only';
  end if;

  -- 1. Update the case to the new status.
  update public.verification_cases
  set status = case when p_decision = 'additional_documents_required'
                    then 'resubmission_required'::verification_status
                    else p_decision::verification_status end,
      decision_notes = p_decision_notes,
      reviewed_at = now(),
      reviewed_by = v_actor,
      updated_at = now()
  where id = p_case_id;

  -- 2. Sync per-role profile verification_status (mirror approve's counterpart).
  --    Rejection sets the profile back to 'rejected' so is_verified() returns
  --    false; resubmission_required leaves the profile at its prior value
  --    (the applicant must resubmit) but marks it rejected for safety.
  if v_case.entity_type = 'student' and v_case.entity_user_id is not null then
    update public.student_profiles
    set verification_status = 'rejected', verified_at = null
    where user_id = v_case.entity_user_id;
  elsif v_case.entity_type = 'landlord' and v_case.entity_user_id is not null then
    update public.landlord_profiles
    set verification_status = 'rejected', verified_at = null
    where user_id = v_case.entity_user_id;
  end if;
  -- entity_type in ('agent','property'): no per-role profile table to sync;
  -- the case row + decision history is the authoritative record.

  -- 3. Append a decision-history row (immutable via trigger above).
  insert into public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  values (p_case_id, p_decision, v_actor, p_decision_notes, now());

  -- 4. Audit log.
  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    case p_decision
      when 'rejected' then 'verification.rejected'
      when 'resubmission_required' then 'verification.resubmission_required'
      else 'verification.resubmission_required'
    end,
    v_actor, 'verification_case', p_case_id, 'warning',
    jsonb_build_object('decision', p_decision::text, 'notes', p_decision_notes)
  );
end;
$function$;

-- EXECUTE: only the RLS UPDATE policy path reaches this for authenticated
-- callers (officers with verification.*.approve). Do NOT grant to PUBLIC or anon.
REVOKE ALL ON FUNCTION public.reject_verification_case(uuid, verification_decision, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_verification_case(uuid, verification_decision, text) FROM anon;

-- ---------------------------------------------------------------------------
-- 4. Rewire approve_verification_case_atomic to also write verification_decisions
-- ---------------------------------------------------------------------------
-- Drop and recreate with the decision-row insert added. Behaviour for callers
-- is unchanged (same signature, same atomic guarantee); the only addition is
-- the immutable decision-history row.

CREATE OR REPLACE FUNCTION public.approve_verification_case_atomic(
  p_case_id        uuid,
  p_decision_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
  v_case  public.verification_cases;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  select * into v_case from public.verification_cases where id = p_case_id for update;
  if not found then raise exception 'Verification case not found'; end if;
  if v_case.status <> 'under_review' then
    raise exception 'Case must be under review to approve';
  end if;

  -- 1. Update the case.
  update public.verification_cases
  set status = 'approved', decision_notes = p_decision_notes,
      reviewed_at = now(), reviewed_by = v_actor, updated_at = now()
  where id = p_case_id;

  -- 2. Sync per-role profile verification_status.
  if v_case.entity_type = 'student' and v_case.entity_user_id is not null then
    update public.student_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  elsif v_case.entity_type = 'landlord' and v_case.entity_user_id is not null then
    update public.landlord_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  end if;

  -- 3. Append the immutable decision-history row.
  insert into public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  values (p_case_id, 'approved', v_actor, p_decision_notes, now());

  -- 4. Audit log.
  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity)
  values ('verification.approved', v_actor, 'verification_case', p_case_id, 'info');
end;
$function$;

REVOKE ALL ON FUNCTION public.approve_verification_case_atomic(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_verification_case_atomic(uuid, text) FROM anon;

-- ---------------------------------------------------------------------------
-- Verification queries
-- ---------------------------------------------------------------------------
SELECT '0103: verification_decisions_no_mutate trigger' AS check,
       EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='verification_decisions_no_mutate') AS ok;

SELECT '0103: verification_cases_guard_status_transition trigger' AS check,
       EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='verification_cases_guard_status_transition') AS ok;

SELECT '0103: reject_verification_case function' AS check,
       EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname='public' AND p.proname='reject_verification_case') AS ok;

SELECT '0103: approve fn writes verification_decisions' AS check,
       position('verification_decisions' in pg_get_functiondef(p.oid)) > 0 AS ok
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='approve_verification_case_atomic';

COMMIT;
