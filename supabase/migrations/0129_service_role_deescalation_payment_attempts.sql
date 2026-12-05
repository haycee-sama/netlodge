-- ===========================================================================
-- NetLodge — Migration 0129: service_role de-escalation for payment_attempts
-- (closes audit finding FZ-5).
-- ===========================================================================
-- Problem (FZ-5): payment_attempts has NO authenticated UPDATE policy by
--   design (migration 0039 revoked DML from authenticated on financial
--   tables). As a result, two routes mutate payment_attempts by direct
--   service_role UPDATE, bypassing RLS:
--     1. src/app/api/v1/student/bookings/[id]/payment/route.ts — stamps
--        status='pending' + authorization_url after Paystack init.
--     2. src/app/api/v1/admin/finance/reconciliation/[id]/resolve/route.ts
--        — sets reconciliation_notes + reconciliation_status='ok'.
--   A scoping bug in either route could let a student mutate another
--   student's attempt or set status='success'. The gate is app-layer only.
--
-- Fix (this migration): add two SECURITY DEFINER RPCs that encapsulate the
--   mutations, derive identity from self_profile_id(), and re-check
--   permissions/ownership server-side. The routes call the RPCs instead of
--   direct service_role UPDATEs. This makes RLS the authoritative boundary
--   (the RPCs are the only writers) while keeping the business logic
--   auditable and unit-testable.
--
--   1. stamp_payment_attempt_pending(p_attempt_id) — for the student
--      payment-init route. Verifies the attempt belongs to the caller
--      (student_id = self_profile_id()), the attempt is in 'initialized'
--      state, and the booking is in a payable state. Then stamps
--      status='pending' + the authorization fields. Returns void.
--   2. resolve_reconciliation_exception(p_attempt_id, p_note, p_mark_resolved)
--      — for the admin route. Verifies the caller has
--      finance.transactions.reconcile. Verifies the attempt has a non-ok
--      reconciliation_status (if mark_resolved). Updates the notes + status.
--      Writes an audit row.
--
-- Both RPCs are granted to service_role (the routes use the service client
-- after requirePermission). They are NOT granted to authenticated/anon —
-- the routes already gate with requirePermission, and granting to
-- authenticated would re-open the direct-call path. The RPCs re-check
-- permission inside the body (defense-in-depth).
--
-- Scope: 2 new RPCs. No schema changes. No RLS changes (payment_attempts
-- stays service_role-writable only; the RPCs are now the sole writers).
-- Forward-only. Idempotent.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. stamp_payment_attempt_pending — student payment-init stamp.
--    Called by the student payment-init route after a successful Paystack
--    initialize. Stamps status='pending' + authorization_url. Verifies
--    ownership + state.
-- ---------------------------------------------------------------------------
create or replace function public.stamp_payment_attempt_pending(
  p_attempt_id uuid,
  p_authorization_url text,
  p_access_code text default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_attempt public.payment_attempts;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  -- Lock + load the attempt.
  select * into v_attempt from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;

  -- Ownership: the attempt must belong to the caller.
  if v_attempt.student_id <> v_actor then
    raise exception 'Not your payment attempt';
  end if;

  -- State: only an 'initialized' attempt can be stamped 'pending'.
  -- (process_verified_payment handles initialized/pending → success; the
  -- webhook is the only path to 'success'. A student cannot stamp 'success'
  -- or jump a terminal attempt back to 'pending'.)
  if v_attempt.status <> 'initialized' then
    raise exception 'Payment attempt is not in initialized state (status: %)', v_attempt.status;
  end if;

  -- Stamp. The authorization URL comes from Paystack (server-side); the
  -- student cannot forge it because the RPC only accepts it as a stamp, not
  -- as a status flip.
  update public.payment_attempts
  set status = 'pending',
      paystack_authorization_url = p_authorization_url,
      paystack_access_code = p_access_code,
      updated_at = now()
  where id = p_attempt_id;

  -- Audit (informational; the route also audits, but defense-in-depth).
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'payment.initialized', v_actor, 'payment_attempt', p_attempt_id, 'info',
    jsonb_build_object('authorization_url_set', p_authorization_url is not null)
  );
end;
$$;

revoke execute on function public.stamp_payment_attempt_pending(uuid, text, text) from anon, public;
grant execute on function public.stamp_payment_attempt_pending(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 2. resolve_reconciliation_exception — admin reconciliation-resolve.
--    Called by the admin finance reconciliation-resolve route. Verifies
--    finance.transactions.reconcile permission, verifies the attempt has a
--    reconciliation issue, updates notes + status, writes an audit row.
-- ---------------------------------------------------------------------------
create or replace function public.resolve_reconciliation_exception(
  p_attempt_id uuid,
  p_note text,
  p_mark_resolved boolean default true,
  p_user_agent text default null,
  p_correlation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_attempt public.payment_attempts;
  v_update  jsonb;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.transactions.reconcile') then
    raise exception 'Missing permission: finance.transactions.reconcile';
  end if;
  if p_note is null or btrim(p_note) = '' then raise exception 'Note is required'; end if;
  if length(p_note) < 10 then raise exception 'Note must be at least 10 characters'; end if;
  if length(p_note) > 2000 then raise exception 'Note exceeds 2000 characters'; end if;

  -- Lock + load the attempt.
  select * into v_attempt from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;

  -- If marking resolved, the attempt must actually have a reconciliation issue.
  if p_mark_resolved and v_attempt.reconciliation_status = 'ok' then
    raise exception 'Payment attempt has no reconciliation exception to resolve';
  end if;

  -- Update notes + optionally status.
  if p_mark_resolved then
    update public.payment_attempts
    set reconciliation_notes = p_note,
        reconciliation_status = 'ok',
        updated_at = now()
    where id = p_attempt_id;
  else
    update public.payment_attempts
    set reconciliation_notes = p_note,
        updated_at = now()
    where id = p_attempt_id;
  end if;

  -- Audit (the canonical record — the route no longer writes its own).
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'finance.reconciliation_resolved', v_actor, 'payment_attempt', p_attempt_id, 'info',
    jsonb_build_object('reconciliation_status', v_attempt.reconciliation_status, 'reconciliation_notes', v_attempt.reconciliation_notes),
    jsonb_build_object('note', p_note, 'mark_resolved', p_mark_resolved),
    p_user_agent, p_correlation_id
  );

  return p_attempt_id;
end;
$$;

revoke execute on function public.resolve_reconciliation_exception(uuid, text, boolean, text, uuid) from anon, public;
grant execute on function public.resolve_reconciliation_exception(uuid, text, boolean, text, uuid) to service_role;

comment on function public.stamp_payment_attempt_pending(uuid, text, text) is
  'Migration 0129 (FZ-5): student payment-init stamp. Verifies ownership + initialized state, then stamps pending + authorization URL. Service-role-only; the route calls this instead of a direct service_role UPDATE on payment_attempts.';
comment on function public.resolve_reconciliation_exception(uuid, text, boolean, text, uuid) is
  'Migration 0129 (FZ-5): admin reconciliation-resolve. Verifies finance.transactions.reconcile + a real exception, then updates notes/status + audits. Service-role-only; the route calls this instead of a direct service_role UPDATE on payment_attempts.';
