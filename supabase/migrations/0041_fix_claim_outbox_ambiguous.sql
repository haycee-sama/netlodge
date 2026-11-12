-- ===========================================================================
-- NetLodge — Migration 0041: Fix claim_outbox_events (replace 0041)
-- ===========================================================================
-- Fix ambiguous column references in the UPDATE RETURNING clause.
-- Use bare column names in RETURNING (they refer to the UPDATE target table).
-- Use aliased CTE column to avoid ambiguity in WHERE.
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
begin
  -- Use a CTE with an aliased column to avoid ambiguity with notification_outbox.id
  -- in the WHERE clause. The RETURNING clause uses bare column names which
  -- unambiguously refer to the UPDATE target (notification_outbox).
  return query
  with claimed as (
    select id as claim_id from public.notification_outbox
    where status = 'pending'
       or (status = 'failed' and next_retry_at is not null and next_retry_at <= now())
    order by created_at
    limit p_limit
    for update skip locked
  )
  update public.notification_outbox
  set status = 'processing',
      attempts = attempts + 1,
      last_attempt_at = now(),
      processing_lease_expires_at = v_lease_expires,
      updated_at = now()
  where id in (select claim_id from claimed)
  returning id, event_type, resource_type, resource_id, recipient_id, payload, attempts;
end;
$$;

grant execute on function public.claim_outbox_events(integer, integer) to service_role;
revoke execute on function public.claim_outbox_events(integer, integer) from anon, public, authenticated;
