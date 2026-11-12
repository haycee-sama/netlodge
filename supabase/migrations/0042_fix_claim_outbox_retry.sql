-- ===========================================================================
-- NetLodge — Migration 0042: Fix claim_outbox_events ambiguous columns (retry)
-- ===========================================================================
-- Migration 0041 was applied but still had ambiguous 'attempts' in RETURNING.
-- This migration replaces the function with a version using aliased CTE columns
-- and bare RETURNING column names (which unambiguously refer to the UPDATE target).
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
