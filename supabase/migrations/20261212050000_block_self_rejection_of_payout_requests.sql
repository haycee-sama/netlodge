-- ============================================================================
-- NetLodge — Prevent payout requesters from rejecting their own requests
-- ============================================================================
-- approve_payout_request already prevents a requester from approving their
-- own payout. Apply the same separation-of-duties rule to rejection.
-- ============================================================================

begin;

create or replace function public.reject_payout_request(
  p_payout_id uuid,
  p_reason text,
  p_user_agent text default null,
  p_correlation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid;
  v_payout public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payouts.approve') then
    raise exception 'Missing permission: finance.payouts.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;

  select * into v_payout
  from public.payout_requests
  where id = p_payout_id
  for update;

  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.request_user_id = v_actor then
    raise exception 'Cannot reject your own payout request';
  end if;
  if v_payout.status <> 'pending' then
    raise exception 'Payout request is not pending (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'rejected',
      reviewed_by = v_actor,
      reviewed_at = now(),
      rejection_reason = p_reason,
      updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'finance.payout_rejected', v_actor, 'payout_request', p_payout_id, 'warning',
    jsonb_build_object(
      'status', v_payout.status,
      'reviewed_by', v_payout.reviewed_by,
      'reviewed_at', v_payout.reviewed_at
    ),
    jsonb_build_object(
      'status', 'rejected',
      'reason', p_reason,
      'reviewed_by', v_actor
    ),
    p_user_agent,
    p_correlation_id
  );

  return p_payout_id;
end;
$$;

revoke execute on function public.reject_payout_request(uuid, text, text, uuid) from anon, public;
grant execute on function public.reject_payout_request(uuid, text, text, uuid) to authenticated, service_role;

do $$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.reject_payout_request(uuid,text,text,uuid)'::regprocedure
  ) into v_definition;

  if position('Cannot reject your own payout request' in v_definition) = 0 then
    raise exception 'Payout rejection self-review safeguard is missing';
  end if;
end;
$$;

commit;
