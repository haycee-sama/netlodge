-- ===========================================================================
-- NetLodge — Migration 0043: Fix claim_outbox_events using SELECT+UPDATE pattern
-- ===========================================================================
-- The RETURN QUERY UPDATE ... RETURNING pattern has scoping conflicts between
-- the function's return type columns and the table columns. Replace with a
-- SELECT FOR UPDATE SKIP LOCKED + UPDATE + RETURN QUERY SELECT pattern.
-- ===========================================================================

create or replace function public.claim_outbox_events(
  p_limit integer default 10,
  p_lease_seconds integer default 60
) returns table(
  id uuid,
  event_type text,
  resource_type text,
  resource_id uuid,
  recipient_id uuid,
  payload jsonb,
  attempts integer
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_lease_expires timestamptz := now() + (p_lease_seconds || ' seconds')::interval;
  v_ids uuid[];
begin
  -- Step 1: Select and lock pending/failed-retry events atomically.
  -- FOR UPDATE SKIP LOCKED ensures concurrent workers don't claim the same event.
  select array_agg(src.id) into v_ids
  from (
    select notification_outbox.id
    from public.notification_outbox
    where notification_outbox.status = 'pending'
       or (notification_outbox.status = 'failed'
           and notification_outbox.next_retry_at is not null
           and notification_outbox.next_retry_at <= now())
    order by notification_outbox.created_at
    limit p_limit
    for update skip locked
  ) src;

  if v_ids is null or array_length(v_ids, 1) is null then
    return;  -- no events to claim
  end if;

  -- Step 2: Update the claimed events to 'processing' with a lease.
  update public.notification_outbox
  set status = 'processing',
      attempts = attempts + 1,
      last_attempt_at = now(),
      processing_lease_expires_at = v_lease_expires,
      updated_at = now()
  where notification_outbox.id = any(v_ids);

  -- Step 3: Return the claimed events (now in 'processing' state).
  return query
  select notification_outbox.id,
         notification_outbox.event_type,
         notification_outbox.resource_type,
         notification_outbox.resource_id,
         notification_outbox.recipient_id,
         notification_outbox.payload,
         notification_outbox.attempts
  from public.notification_outbox
  where notification_outbox.id = any(v_ids);
end;
$$;

grant execute on function public.claim_outbox_events(integer, integer) to service_role;
revoke execute on function public.claim_outbox_events(integer, integer) from anon, public, authenticated;
