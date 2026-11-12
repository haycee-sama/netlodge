-- ===========================================================================
-- NetLodge — Migration 0044: Fix claim_outbox_events using explicit RETURN NEXT
-- ===========================================================================
-- The RETURN QUERY SELECT pattern conflicts between the function's OUT variable
-- `attempts` and the table column `notification_outbox.attempts`. Use explicit
-- variable assignment + RETURN NEXT instead.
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
  v_rec record;
begin
  -- Step 1: Select and lock pending/failed-retry events atomically.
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
    return;
  end if;

  -- Step 2: Update the claimed events to 'processing' with a lease.
  update public.notification_outbox
  set status = 'processing',
      attempts = attempts + 1,
      last_attempt_at = now(),
      processing_lease_expires_at = v_lease_expires,
      updated_at = now()
  where notification_outbox.id = any(v_ids);

  -- Step 3: Return the claimed events using explicit variable assignment
  -- to avoid the OUT variable / table column name conflict.
  for v_rec in
    select notification_outbox.id as rec_id,
           notification_outbox.event_type as rec_event_type,
           notification_outbox.resource_type as rec_resource_type,
           notification_outbox.resource_id as rec_resource_id,
           notification_outbox.recipient_id as rec_recipient_id,
           notification_outbox.payload as rec_payload,
           notification_outbox.attempts as rec_attempts
    from public.notification_outbox
    where notification_outbox.id = any(v_ids)
  loop
    id := v_rec.rec_id;
    event_type := v_rec.rec_event_type;
    resource_type := v_rec.rec_resource_type;
    resource_id := v_rec.rec_resource_id;
    recipient_id := v_rec.rec_recipient_id;
    payload := v_rec.rec_payload;
    attempts := v_rec.rec_attempts;
    return next;
  end loop;
end;
$$;

grant execute on function public.claim_outbox_events(integer, integer) to service_role;
revoke execute on function public.claim_outbox_events(integer, integer) from anon, public, authenticated;
