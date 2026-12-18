-- Trigger functions are not callable as ordinary RPCs. Their EXECUTE
-- grants were inherited from PostgreSQL's default PUBLIC function grant.
-- Revoke API-role access; existing triggers continue to execute as triggers.

revoke all on function public.guard_agent_assignment_permission_insert() from public, anon, authenticated, service_role;
revoke all on function public.guard_agent_assignment_permission_update() from public, anon, authenticated, service_role;
revoke all on function public.ledger_no_delete() from public, anon, authenticated, service_role;
revoke all on function public.retention_runs_no_mutate() from public, anon, authenticated, service_role;
revoke all on function public.security_events_no_mutate() from public, anon, authenticated, service_role;
revoke all on function public.sync_property_verification_status() from public, anon, authenticated, service_role;
revoke all on function public.verification_cases_guard_status_transition() from public, anon, authenticated, service_role;
revoke all on function public.verification_decisions_no_mutate() from public, anon, authenticated, service_role;

do $assert$
declare
  v_count integer;
begin
  select count(*) into v_count
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
    and p.proname = any(array['guard_agent_assignment_permission_insert', 'guard_agent_assignment_permission_update', 'ledger_no_delete', 'retention_runs_no_mutate', 'security_events_no_mutate', 'sync_property_verification_status', 'verification_cases_guard_status_transition', 'verification_decisions_no_mutate']::text[])
    and exists(select 1 from pg_trigger t where t.tgfoid=p.oid and not t.tgisinternal)
    and (
      has_function_privilege('anon',p.oid,'execute')
      or has_function_privilege('authenticated',p.oid,'execute')
      or has_function_privilege('service_role',p.oid,'execute')
    );
  if v_count <> 0 then
    raise exception 'Trigger-only functions remain executable by API roles: %', v_count;
  end if;

  select count(*) into v_count
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
    and p.proname = any(array['guard_agent_assignment_permission_insert', 'guard_agent_assignment_permission_update', 'ledger_no_delete', 'retention_runs_no_mutate', 'security_events_no_mutate', 'sync_property_verification_status', 'verification_cases_guard_status_transition', 'verification_decisions_no_mutate']::text[])
    and exists(select 1 from pg_trigger t where t.tgfoid=p.oid and not t.tgisinternal);
  if v_count <> 8 then
    raise exception 'Expected 8 attached trigger-only functions, found %', v_count;
  end if;
end;
$assert$;
