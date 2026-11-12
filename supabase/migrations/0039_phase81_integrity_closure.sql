-- ===========================================================================
-- NetLodge — Migration 0039: Phase 8.1 financial integrity closure
-- ===========================================================================
-- Two concerns:
--
-- A. Defense-in-depth: revoke unnecessary DML grants from authenticated on
--    financial_ledger_entries (same pattern as Phase 7 migration 0034 for
--    booking tables). authenticated retains SELECT only; writes go through
--    SECURITY DEFINER RPCs.
--
-- B. Notification outbox (§8): transactional outbox pattern to prevent
--    notification loss when the application crashes between DB commit and
--    notification delivery. The allocate_booking_finances RPC writes an
--    outbox entry in the same transaction as the ledger entries. A separate
--    worker (future phase) reads the outbox and delivers notifications.
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- A. Revoke unnecessary DML grants from authenticated on financial tables
-- ---------------------------------------------------------------------------
revoke insert, update, delete, trigger, truncate on
  public.financial_ledger_entries
  from authenticated;

revoke insert, update, delete, trigger, truncate on
  public.booking_financial_allocations
  from authenticated;

revoke insert, update, delete, trigger, truncate on
  public.payout_requests
  from authenticated;

revoke insert, update, delete, trigger, truncate on
  public.referral_attribution_snapshots
  from authenticated;

-- authenticated retains SELECT (RLS-gated) on all financial tables.
-- service_role retains all privileges (trusted server-side path).

-- ---------------------------------------------------------------------------
-- B. Notification outbox
-- ---------------------------------------------------------------------------
create type public.outbox_status as enum (
  'pending',
  'processing',
  'delivered',
  'failed'
);

create table public.notification_outbox (
  id              uuid primary key default gen_random_uuid(),
  event_type      text not null,             -- 'payment_success', 'finance.allocated', etc.
  resource_type   text not null,             -- 'booking', 'payment_attempt', 'payout_request'
  resource_id     uuid not null,
  recipient_id    uuid not null references public.profiles(id) on delete restrict,
  payload         jsonb not null,            -- notification content (title, message, metadata)
  status          public.outbox_status not null default 'pending',
  attempts        integer not null default 0,
  last_attempt_at timestamptz,
  delivered_at    timestamptz,
  error_message   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index outbox_status_idx on public.notification_outbox (status, created_at) where status in ('pending', 'failed');
create index outbox_recipient_idx on public.notification_outbox (recipient_id);
create index outbox_resource_idx on public.notification_outbox (resource_type, resource_id);

-- RLS: users see their own outbox entries; admins see all.
alter table public.notification_outbox enable row level security;

create policy outbox_select_own on public.notification_outbox
  for select to authenticated
  using (
    recipient_id = public.self_profile_id()
    or public.has_permission(public.self_profile_id(), 'admin.finance.read_all')
  );

-- No INSERT/UPDATE/DELETE policies for authenticated — writes go through
-- SECURITY DEFINER RPCs (which insert outbox entries transactionally).
grant select on public.notification_outbox to authenticated;
revoke all on public.notification_outbox from anon, public;
grant all on public.notification_outbox to service_role;

-- ---------------------------------------------------------------------------
-- Update allocate_booking_finances to write outbox entry in same transaction
-- ---------------------------------------------------------------------------
create or replace function public.allocate_booking_finances(
  p_booking_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor           uuid;
  v_booking         public.bookings;
  v_cost            public.booking_cost_breakdowns;
  v_payment         public.payment_attempts;
  v_transaction_id  uuid := gen_random_uuid();
  v_referrer        uuid;
  v_referral_id     uuid;
  v_attributed      boolean := false;
  v_attribution_reason text;
  v_existing_alloc  uuid;
  v_overlap_count   bigint;
  v_item            public.booking_items;
begin
  v_actor := public.self_profile_id();
  if v_actor is not null then
    if not public.has_permission(v_actor, 'finance.ledger.read') then
      raise exception 'Missing permission: finance.ledger.read';
    end if;
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  select transaction_id into v_existing_alloc
  from public.booking_financial_allocations where booking_id = p_booking_id;
  if v_existing_alloc is not null then
    return v_existing_alloc;
  end if;

  if v_booking.status not in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed') then
    raise exception 'Booking is not confirmed (status: %)', v_booking.status;
  end if;

  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  select * into v_payment
  from public.payment_attempts
  where booking_id = p_booking_id and status = 'success'
  order by provider_verified_at desc
  limit 1;
  if not found then raise exception 'No successful payment found'; end if;

  if v_payment.amount_kobo <> v_cost.total_kobo then
    raise exception 'Payment amount (%) does not match cost snapshot (%)', v_payment.amount_kobo, v_cost.total_kobo;
  end if;

  if v_payment.reconciliation_status not in ('ok', 'late_payment') then
    raise exception 'Payment has reconciliation exception: %', v_payment.reconciliation_status;
  end if;

  if v_cost.referrer_user_id is not null then
    select id into v_referral_id
    from public.referrals
    where referred_user_id = v_booking.student_id
      and referrer_user_id = v_cost.referrer_user_id
      and status = 'qualified'
    order by attributed_at desc
    limit 1;
    if v_referral_id is not null then
      v_referrer := v_cost.referrer_user_id;
      v_attributed := true;
      v_attribution_reason := 'qualified_referral';
    else
      v_attribution_reason := 'referral_no_longer_qualified';
    end if;
  else
    v_attribution_reason := 'no_referrer_in_snapshot';
  end if;

  if v_referrer = v_booking.student_id then
    v_referrer := null;
    v_attributed := false;
    v_attribution_reason := 'self_referral_blocked';
  end if;

  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
    account_code, debit_kobo, description, actor_user_id, idempotency_key
  ) values (
    v_transaction_id, 'payment_received', 'booking', p_booking_id, p_booking_id, v_payment.id,
    '1000', v_cost.total_kobo, 'Payment received for booking', v_actor,
    'alloc-' || p_booking_id::text
  );

  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
    account_code, credit_kobo, description, actor_user_id
  ) values (
    v_transaction_id, 'landlord_payable', 'booking', p_booking_id, p_booking_id, v_payment.id,
    '3000', v_cost.rent_kobo, 'Rent payable to landlord', v_actor
  );

  if v_cost.service_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'service_fee_revenue', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '2000', v_cost.service_fee_kobo, 'Service fee (5.5%) revenue', v_actor
    );
  end if;

  if v_cost.finding_fee_kobo > 0 then
    if v_attributed and v_referrer is not null then
      insert into public.financial_ledger_entries (
        transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
        account_code, credit_kobo, description, actor_user_id
      ) values (
        v_transaction_id, 'referrer_payable', 'booking', p_booking_id, p_booking_id, v_payment.id,
        '4000', v_cost.finding_fee_kobo, 'Finding fee (10%) attributed to referrer', v_actor
      );
    else
      insert into public.financial_ledger_entries (
        transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
        account_code, credit_kobo, description, actor_user_id
      ) values (
        v_transaction_id, 'finding_fee_attribution', 'booking', p_booking_id, p_booking_id, v_payment.id,
        '2100', v_cost.finding_fee_kobo, 'Finding fee (10%) NetLodge revenue', v_actor
      );
    end if;
  end if;

  if v_cost.legal_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'legal_fee_allocation', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '3100', v_cost.legal_fee_kobo, 'Legal fee payable to landlord', v_actor
    );
  end if;

  if v_cost.caution_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'caution_fee_liability', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '3200', v_cost.caution_fee_kobo, 'Caution fee liability (return conditions apply)', v_actor
    );
  end if;

  select count(*) into v_overlap_count
  from (
    select sum(debit_kobo) as d, sum(credit_kobo) as c
    from public.financial_ledger_entries where transaction_id = v_transaction_id
  ) s
  where s.d <> s.c;
  if v_overlap_count > 0 then
    raise exception 'Ledger imbalance: debits do not equal credits';
  end if;

  insert into public.booking_financial_allocations (
    booking_id, payment_attempt_id, transaction_id,
    rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo,
    referrer_user_id, referrer_attributed, allocation_snapshot
  ) values (
    p_booking_id, v_payment.id, v_transaction_id,
    v_cost.rent_kobo, v_cost.service_fee_kobo, v_cost.finding_fee_kobo,
    v_cost.legal_fee_kobo, v_cost.caution_fee_kobo, v_cost.total_kobo,
    v_referrer, v_attributed,
    jsonb_build_object(
      'cost_snapshot', row_to_json(v_cost),
      'attribution_reason', v_attribution_reason,
      'fee_rule_version', v_cost.fee_rule_version
    )
  );

  insert into public.referral_attribution_snapshots (
    booking_id, referrer_user_id, referral_id, attributed, attribution_reason
  ) values (
    p_booking_id, v_referrer, v_referral_id, v_attributed, v_attribution_reason
  );

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'finance.allocated', v_actor, 'booking', p_booking_id, 'info',
    jsonb_build_object(
      'transaction_id', v_transaction_id,
      'total_kobo', v_cost.total_kobo,
      'referrer_attributed', v_attributed,
      'attribution_reason', v_attribution_reason
    )
  );

  -- §8: Transactional notification outbox — written in the SAME transaction
  -- as the ledger entries. If the transaction commits, the outbox entry is
  -- durable. A future worker reads 'pending' entries and delivers them.
  -- If the app crashes between commit and delivery, the entry persists
  -- and will be delivered on the next worker run.
  insert into public.notification_outbox (
    event_type, resource_type, resource_id, recipient_id, payload
  ) values (
    'finance.allocated', 'booking', p_booking_id, v_booking.student_id,
    jsonb_build_object(
      'title', 'Payment confirmed and funds allocated',
      'message', 'Your booking has been confirmed. Total allocated: ' || v_cost.total_kobo || ' kobo.',
      'booking_id', p_booking_id,
      'transaction_id', v_transaction_id,
      'total_kobo', v_cost.total_kobo
    )
  );

  return v_transaction_id;
end;
$$;

grant execute on function public.allocate_booking_finances(uuid) to service_role;
revoke execute on function public.allocate_booking_finances(uuid) from anon, public, authenticated;

-- ===========================================================================
-- End of migration 0039
-- ===========================================================================
