-- Rollback for 0110: run_retention_dry_run authorization check
-- Restores the 0107 version (no internal authz check). Re-run 0107 to fully
-- restore; this rollback only removes the authz check by recreating without it.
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
begin
  v_self := coalesce(p_initiated_by, public.self_profile_id());
  for r in
    select id, data_category, target_table, eligibility_predicate
    from public.retention_policies
    where approved_at is not null and retention_period_days is not null
  loop
    if r.target_table !~ '^[a-z_]+\.[a-z_]+$' then
      v_msg := 'Invalid target_table format: ' || r.target_table;
      insert into public.retention_runs (policy_id, mode, status, started_at, completed_at, initiated_by, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_self, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0; p_status := 'failed:'||v_msg;
      return next; continue;
    end if;
    begin
      execute format('select count(*) from %s', r.target_table) into v_count;
      v_aff := 0;
      if r.eligibility_predicate is not null and r.eligibility_predicate <> '' then
        if r.eligibility_predicate ~ '[;]|(--)' then raise exception 'Forbidden chars'; end if;
        execute format('select count(*) from %s where %s', r.target_table, r.eligibility_predicate) into v_aff;
      end if;
      insert into public.retention_runs (policy_id, mode, status, started_at, completed_at, initiated_by, records_examined, records_affected)
      values (r.id, 'dry_run', 'completed', now(), now(), v_self, v_count::integer, v_aff::integer) returning id into v_run_id;
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := v_count; p_records_affected := v_aff; p_status := 'completed';
      return next;
    exception when others then
      v_msg := sqlerrm;
      insert into public.retention_runs (policy_id, mode, status, started_at, completed_at, initiated_by, records_examined, records_affected, error_message)
      values (r.id, 'dry_run', 'failed', now(), now(), v_self, 0, 0, v_msg);
      p_policy_id := r.id; p_data_category := r.data_category;
      p_records_examined := 0; p_records_affected := 0; p_status := 'failed:'||v_msg;
      return next;
    end;
  end loop;
end;
$function$;

COMMIT;
