-- ============================================================================
-- Migration 0107: Phase 6 fixups (grants, jsonb redaction, ambiguous column)
-- ============================================================================
-- Fixes three defects found during Phase 6 test suite execution:
--
-- 1. approve_verification_case_atomic lost its authenticated EXECUTE grant.
--    Migration 0103 did `REVOKE ALL ... FROM PUBLIC` which removed the
--    inherited grant that `authenticated` relied on. Officers (who run as
--    `authenticated`) can no longer call the function → verification approvals
--    are broken. Fix: explicitly GRANT EXECUTE TO authenticated.
--
-- 2. log_security_event metadata redaction fails with `Token "*" is invalid`
--    because `jsonb_object_agg(key, '***REDACTED***')` treats the literal as
--    JSON to parse, and `***` is not valid JSON. Fix: wrap in to_jsonb().
--
-- 3. run_retention_dry_run fails with `column reference "data_category" is
--    ambiguous` because the RETURNS TABLE column `data_category` clashes with
--    the FOR-loop record field `r.data_category`. Fix: use a different OUT
--    column name (p_data_category) and alias in RETURN NEXT.
--
-- NON-DESTRUCTIVE: only function bodies + grants. No data touched.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Re-grant EXECUTE on approve_verification_case_atomic to authenticated
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.approve_verification_case_atomic(uuid, text) TO authenticated;

-- Defence-in-depth: also ensure reject_verification_case keeps authenticated
-- (0103 already grants it, but be explicit in case of future drift).
GRANT EXECUTE ON FUNCTION public.reject_verification_case(uuid, verification_decision, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 1b. Fix reject_verification_case: cannot cast verification_decision enum
--     to verification_status enum directly. Map explicitly.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_verification_case(
  p_case_id        uuid,
  p_decision       verification_decision,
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
  v_new_status verification_status;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  select * into v_case from public.verification_cases where id = p_case_id for update;
  if not found then raise exception 'Verification case not found'; end if;

  if v_case.status <> 'under_review' then
    raise exception 'Case must be under review to decide (current: %)', v_case.status;
  end if;

  if p_decision not in ('rejected','resubmission_required','additional_documents_required') then
    raise exception 'reject_verification_case accepts rejected / resubmission_required / additional_documents_required only';
  end if;

  -- Map decision enum -> status enum (PostgreSQL cannot cast enum-to-enum directly)
  v_new_status := case p_decision
    when 'rejected' then 'rejected'::verification_status
    when 'resubmission_required' then 'resubmission_required'::verification_status
    when 'additional_documents_required' then 'resubmission_required'::verification_status
  end;

  update public.verification_cases
  set status = v_new_status,
      decision_notes = p_decision_notes,
      reviewed_at = now(),
      reviewed_by = v_actor,
      updated_at = now()
  where id = p_case_id;

  if v_case.entity_type = 'student' and v_case.entity_user_id is not null then
    update public.student_profiles
    set verification_status = 'rejected', verified_at = null
    where user_id = v_case.entity_user_id;
  elsif v_case.entity_type = 'landlord' and v_case.entity_user_id is not null then
    update public.landlord_profiles
    set verification_status = 'rejected', verified_at = null
    where user_id = v_case.entity_user_id;
  end if;

  insert into public.verification_decisions
    (verification_case_id, decision, decided_by, reason, decided_at)
  values (p_case_id, p_decision, v_actor, p_decision_notes, now());

  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    case p_decision
      when 'rejected' then 'verification.rejected'
      else 'verification.resubmission_required'
    end,
    v_actor, 'verification_case', p_case_id, 'warning',
    jsonb_build_object('decision', p_decision::text, 'notes', p_decision_notes)
  );
end;
$function$;

REVOKE ALL ON FUNCTION public.reject_verification_case(uuid, verification_decision, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_verification_case(uuid, verification_decision, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.reject_verification_case(uuid, verification_decision, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Fix log_security_event metadata redaction (to_jsonb wrap)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_security_event(
  p_category       public.security_event_category,
  p_description    text,
  p_outcome        public.security_event_outcome DEFAULT 'blocked',
  p_severity       public.audit_severity         DEFAULT 'warning',
  p_actor_user_id  uuid                          DEFAULT NULL,
  p_actor_type     text                          DEFAULT 'user',
  p_resource_type  text                          DEFAULT NULL,
  p_resource_id    uuid                          DEFAULT NULL,
  p_ip_address     inet                          DEFAULT NULL,
  p_user_agent     text                          DEFAULT NULL,
  p_correlation_id uuid                          DEFAULT NULL,
  p_metadata       jsonb                         DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_id      uuid;
  v_meta    jsonb := p_metadata;
  v_self    uuid;
begin
  if p_actor_user_id is null and p_actor_type in ('user','service_worker') then
    v_self := public.self_profile_id();
    if v_self is not null then
      p_actor_user_id := v_self;
    end if;
  end if;

  -- Redact obvious secret keys from metadata (defence-in-depth).
  -- to_jsonb() wraps the redaction string as a JSON string value so the
  -- `***` is not parsed as JSON syntax.
  if v_meta is not null then
    select jsonb_object_agg(key,
      case
        when lower(key) ~ '(password|secret|token|cvv|pan|card|key|authorization)'
          then to_jsonb('***REDACTED***'::text)
        else value
      end) into v_meta
    from jsonb_each(v_meta);
  end if;

  insert into public.security_events
    (category, outcome, severity, description,
     actor_user_id, actor_type, resource_type, resource_id,
     ip_address, user_agent, correlation_id, metadata)
  values
    (p_category, p_outcome, p_severity, p_description,
     p_actor_user_id, p_actor_type, p_resource_type, p_resource_id,
     p_ip_address, p_user_agent, p_correlation_id, coalesce(v_meta,'{}'::jsonb))
  returning id into v_id;

  return v_id;
end;
$function$;

REVOKE ALL ON FUNCTION public.log_security_event(
  public.security_event_category, text, public.security_event_outcome,
  public.audit_severity, uuid, text, text, uuid, inet, text, uuid, jsonb
) FROM PUBLIC;
-- log_security_event is callable by authenticated (app denial handlers) +
-- service_role (workers). anon must NOT call it (could forge events).
REVOKE ALL ON FUNCTION public.log_security_event(
  public.security_event_category, text, public.security_event_outcome,
  public.audit_severity, uuid, text, text, uuid, inet, text, uuid, jsonb
) FROM anon;
GRANT EXECUTE ON FUNCTION public.log_security_event(
  public.security_event_category, text, public.security_event_outcome,
  public.audit_severity, uuid, text, text, uuid, inet, text, uuid, jsonb
) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Fix run_retention_dry_run ambiguous column (rename OUT col)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.run_retention_dry_run(uuid);

CREATE OR REPLACE FUNCTION public.run_retention_dry_run(p_initiated_by uuid DEFAULT NULL)
RETURNS TABLE(
  p_policy_id        uuid,
  p_data_category    text,
  p_records_examined bigint,
  p_records_affected bigint,
  p_status           text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  r         record;
  v_count   bigint;
  v_self    uuid;
  v_run_id  uuid;
  v_msg     text;
  v_aff     bigint := 0;
begin
  v_self := coalesce(p_initiated_by, public.self_profile_id());

  for r in
    select id, data_category, target_table, eligibility_predicate
    from public.retention_policies
    where approved_at is not null
      and retention_period_days is not null
  loop
    if r.target_table !~ '^[a-z_]+\.[a-z_]+$' then
      v_msg := 'Invalid target_table format: ' || r.target_table;
      insert into public.retention_runs (policy_id, mode, status, started_at, completed_at, initiated_by, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_self, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0;
      p_status := 'failed:'||v_msg;
      return next;
      continue;
    end if;

    begin
      execute format('select count(*) from %s', r.target_table) into v_count;

      v_aff := 0;
      if r.eligibility_predicate is not null and r.eligibility_predicate <> '' then
        if r.eligibility_predicate ~ '[;]|(--)' then
          raise exception 'Eligibility predicate contains forbidden characters';
        end if;
        execute format('select count(*) from %s where %s', r.target_table, r.eligibility_predicate)
          into v_aff;
      end if;

      insert into public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by,
         records_examined, records_affected)
      values (r.id, 'dry_run', 'completed', now(), now(), v_self,
              v_count::integer, v_aff::integer)
      returning id into v_run_id;

      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := v_count; p_records_affected := v_aff;
      p_status := 'completed';
      return next;
    exception when others then
      v_msg := sqlerrm;
      insert into public.retention_runs
        (policy_id, mode, status, started_at, completed_at, initiated_by,
         records_examined, records_affected, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_self, 0, 0, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0;
      p_status := 'failed:'||v_msg;
      return next;
    end;
  end loop;
end;
$function$;

REVOKE ALL ON FUNCTION public.run_retention_dry_run(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_retention_dry_run(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.run_retention_dry_run(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Verification queries
-- ---------------------------------------------------------------------------
SELECT '0107: approve fn granted to authenticated' AS check,
       has_function_privilege('authenticated','approve_verification_case_atomic(uuid, text)','execute') AS ok;

SELECT '0107: reject fn granted to authenticated' AS check,
       has_function_privilege('authenticated','reject_verification_case(uuid, verification_decision, text)','execute') AS ok;

SELECT '0107: log_security_event not granted to anon' AS check,
       NOT has_function_privilege('anon','log_security_event(public.security_event_category, text, public.security_event_outcome, public.audit_severity, uuid, text, text, uuid, inet, text, uuid, jsonb)','execute') AS ok;

SELECT '0107: run_retention_dry_run returns 5 cols' AS check,
       (select count(*) = 5 from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        join pg_type t on t.oid=p.prorettype
        where n.nspname='public' and p.proname='run_retention_dry_run'
        and t.typtype='c') AS ok;

COMMIT;
