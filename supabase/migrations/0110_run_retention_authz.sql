-- ============================================================================
-- Migration 0110: run_retention_dry_run internal authorization check (F-010)
-- ============================================================================
-- Phase 8 §26 — Unauthorized RPC testing found that run_retention_dry_run
-- was granted EXECUTE to authenticated in migration 0107, but the function
-- body does NOT check admin.compliance.manage internally. Any authenticated
-- user can invoke it and read retention policy counts.
--
-- This migration adds an internal permission check so only callers holding
-- admin.compliance.manage (or service_role) can execute it. The EXECUTE grant
-- to authenticated is retained (so the function is callable from the API
-- layer), but the function now enforces authorization itself.
--
-- NON-DESTRUCTIVE: only replaces the function body. No data touched.
-- ============================================================================

BEGIN;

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
  v_actor   uuid;
begin
  -- Authorization: caller must hold admin.compliance.manage, OR be service_role.
  -- service_role bypasses RLS but still executes this function; detect it via
  -- current_setting('role') = 'service_role'.
  if current_setting('role') <> 'service_role' then
    v_self := public.self_profile_id();
    if v_self is null or not public.has_permission(v_self, 'admin.compliance.manage') then
      raise exception 'Unauthorized: admin.compliance.manage required to run retention dry-run';
    end if;
    v_actor := coalesce(p_initiated_by, v_self);
  else
    v_actor := p_initiated_by;
  end if;

  for r in
    select id, data_category, target_table, eligibility_predicate
    from public.retention_policies
    where approved_at is not null
      and retention_period_days is not null
  loop
    if r.target_table !~ '^[a-z_]+\.[a-z_]+$' then
      v_msg := 'Invalid target_table format: ' || r.target_table;
      insert into public.retention_runs (policy_id, mode, status, started_at, completed_at, initiated_by, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_actor, v_msg);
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
      values (r.id, 'dry_run', 'completed', now(), now(), v_actor,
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
      values (r.id, 'dry_run', 'failed', now(), now(), v_actor, 0, 0, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0;
      p_status := 'failed:'||v_msg;
      return next;
    end;
  end loop;
end;
$function$;

REVOKE ALL ON FUNCTION public.run_retention_dry_run(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_retention_dry_run(uuid) TO authenticated, service_role;

-- Verification
SELECT '0110: run_retention_dry_run has authorization check' AS check,
       position('admin.compliance.manage' in pg_get_functiondef(p.oid)) > 0 AS ok
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='run_retention_dry_run';

COMMIT;
