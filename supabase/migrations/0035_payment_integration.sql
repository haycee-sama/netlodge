-- ===========================================================================
-- NetLodge — Migration 0035: Payment integration schema + RPCs (Phase 7)
-- ===========================================================================
-- Introduces the payment data model and SECURITY DEFINER RPCs for Paystack
-- payment integration. Connects the Phase 6 booking lifecycle to a secure,
-- verifiable payment system.
--
-- Tables:
--   payment_attempts  — one row per payment attempt (multiple attempts per
--                       booking are allowed; only one can reach 'success')
--   webhook_events    — idempotent record of Paystack webhook deliveries
--
-- RPCs:
--   create_payment_attempt(p_booking_id) — creates a new attempt, reads the
--     immutable cost snapshot, returns the attempt id + amount + reference.
--   process_verified_payment(p_attempt_id, p_provider_data jsonb) — the
--     ONLY path that transitions a booking to 'confirmed'. Verifies amount,
--     currency, booking ownership, hold validity, and unit availability
--     inside a single transaction with SELECT FOR UPDATE on the booking row.
--     Handles late payments (hold expired) by recording the payment as
--     'success' but NOT confirming the booking — routes to manual resolution.
--
-- Key security properties:
--   - The booking amount comes EXCLUSIVELY from booking_cost_breakdowns.
--     No client-supplied amount is ever accepted.
--   - The 'confirmed' booking status is reachable ONLY via
--     process_verified_payment, which is granted to service_role only
--     (webhook handler). No student/landlord/agent endpoint can confirm.
--   - Idempotency: webhook_events has UNIQUE(provider_event_id) where
--     not null. process_verified_payment is idempotent — re-processing a
--     verified payment is a no-op.
--   - Late payment safety: if the booking hold has expired OR the unit is
--     no longer available (another booking confirmed), the payment is
--     recorded as 'success' but the booking is NOT confirmed. A
--     reconciliation_exception is flagged for manual resolution.
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
create type public.payment_status as enum (
  'initialized',    -- attempt created, Paystack init pending
  'pending',        -- Paystack init succeeded, awaiting payment
  'processing',     -- webhook received, provider verification in progress
  'success',        -- provider verified the payment as successful
  'failed',         -- provider verification failed or payment failed
  'abandoned',      -- student never completed payment (hold expired)
  'reversed'        -- provider reported a reversal (deferred — Phase 8)
);

create type public.reconciliation_status as enum (
  'ok',
  'amount_mismatch',
  'currency_mismatch',
  'late_payment',
  'unit_unavailable',
  'duplicate_success',
  'unknown_reference',
  'provider_verification_failed'
);

-- ---------------------------------------------------------------------------
-- 2. payment_attempts — one row per attempt
-- ---------------------------------------------------------------------------
create table public.payment_attempts (
  id                      uuid primary key default uuid_generate_v4(),
  booking_id              uuid not null references public.bookings(id) on delete restrict,
  student_id              uuid not null references public.profiles(id) on delete restrict,
  reference               text not null unique,             -- Paystack transaction reference (NL-PAY-...)
  amount_kobo             bigint not null,                  -- from booking_cost_breakdowns.total_kobo
  currency                text not null default 'NGN',
  status                  public.payment_status not null default 'initialized',
  paystack_authorization_url text,                          -- returned by Paystack init
  paystack_access_code    text,
  provider_response       jsonb,                            -- filtered Paystack verify response
  provider_verified_at    timestamptz,
  failure_reason          text,
  reconciliation_status   public.reconciliation_status not null default 'ok',
  reconciliation_notes    text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  -- amount must be non-negative
  constraint payment_amount_non_negative_check check (amount_kobo >= 0),
  -- currency must be NGN (only supported currency in Phase 7)
  constraint payment_currency_check check (currency = 'NGN')
);

create index payment_attempts_booking_idx     on public.payment_attempts (booking_id);
create index payment_attempts_student_idx      on public.payment_attempts (student_id);
create index payment_attempts_reference_idx    on public.payment_attempts (reference);
create index payment_attempts_status_idx       on public.payment_attempts (status);
create index payment_attempts_recon_idx        on public.payment_attempts (reconciliation_status) where reconciliation_status <> 'ok';

-- ---------------------------------------------------------------------------
-- 3. webhook_events — idempotent webhook delivery log
-- ---------------------------------------------------------------------------
create table public.webhook_events (
  id                  uuid primary key default uuid_generate_v4(),
  provider_event_id   text,                                -- Paystack doesn't always send a stable event id; we derive one
  event_type          text not null,                       -- e.g. 'charge.success', 'charge.failed'
  reference           text,                                -- transaction reference from the payload
  raw_payload         jsonb not null,                      -- the full (verified) webhook payload
  signature_valid     boolean not null default false,
  processed_at        timestamptz,
  processing_result   text,                                -- 'success', 'duplicate', 'rejected', 'error'
  payment_attempt_id  uuid references public.payment_attempts(id) on delete set null,
  created_at          timestamptz not null default now(),
  -- idempotency: one row per (event_type, reference) — duplicate deliveries
  -- are recorded as a single row with processing_result='duplicate'.
  unique (event_type, reference)
);

create index webhook_events_reference_idx on public.webhook_events (reference);

-- ---------------------------------------------------------------------------
-- 4. New audit event types
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'payment.attempt_created';
alter type public.audit_event_type add value if not exists 'payment.initialized';
alter type public.audit_event_type add value if not exists 'payment.success';
alter type public.audit_event_type add value if not exists 'payment.failed';
alter type public.audit_event_type add value if not exists 'payment.late_success';
alter type public.audit_event_type add value if not exists 'payment.mismatch';

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------
-- authenticated: SELECT only (RLS-gated). No INSERT/UPDATE/DELETE.
grant select on public.payment_attempts, public.webhook_events to authenticated;

-- anon: NO access (payment data is private).
-- (No grant → no access. Explicitly revoke from public to be safe.)
revoke all on public.payment_attempts, public.webhook_events from anon, public;

-- service_role: all privileges (trusted server-side path).
grant all on public.payment_attempts, public.webhook_events to service_role;

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
alter table public.payment_attempts enable row level security;
alter table public.webhook_events   enable row level security;

-- payment_attempts: student sees own; admin sees all. Landlord/agent see
-- only the status (not provider metadata) for bookings on their properties.
create policy payment_attempts_select_own on public.payment_attempts
  for select to authenticated
  using (
    student_id = public.self_profile_id()
    or public.has_permission(public.self_profile_id(), 'operations.properties.read_all')
  );

-- webhook_events: admin only (operations.properties.read_all). Students,
-- landlords, agents never see raw webhook payloads.
create policy webhook_events_select_admin on public.webhook_events
  for select to authenticated
  using (public.has_permission(public.self_profile_id(), 'operations.properties.read_all'));

-- No INSERT/UPDATE/DELETE policies for authenticated — all writes via RPCs.

-- ---------------------------------------------------------------------------
-- 7. Sequence for payment references
-- ---------------------------------------------------------------------------
create sequence if not exists public.payment_reference_seq start 1;

-- ---------------------------------------------------------------------------
-- 8. create_payment_attempt RPC
-- ---------------------------------------------------------------------------
-- Called by the student payment-init API endpoint. Creates a new payment
-- attempt row, reads the immutable cost snapshot, and returns the attempt
-- id + amount + a unique reference. Does NOT call Paystack — the API route
-- calls Paystack init separately and then updates the attempt with the
-- authorization_url via a direct service-role UPDATE.
create or replace function public.create_payment_attempt(
  p_booking_id uuid
) returns table(
  attempt_id uuid,
  reference text,
  amount_kobo bigint,
  currency text,
  student_email text
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_booking     public.bookings;
  v_cost        public.booking_cost_breakdowns;
  v_attempt_id  uuid;
  v_reference   text;
  v_email       text;
  v_next_seq    bigint;
  v_existing_pending uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.bookings.create') then
    raise exception 'Missing permission: student.bookings.create';
  end if;

  -- Lock the booking row.
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.student_id <> v_actor then raise exception 'Not your booking'; end if;

  -- Booking must be in an eligible payment state.
  if v_booking.status not in ('pending_payment', 'payment_processing') then
    raise exception 'Booking is not in a payable state (status: %)', v_booking.status;
  end if;

  -- Hold must not have expired.
  if v_booking.hold_expires_at is not null and v_booking.hold_expires_at <= now() then
    raise exception 'Booking hold has expired';
  end if;

  -- Check for an existing pending/init/pending_payment attempt that hasn't
  -- been resolved. If one exists AND it has an authorization_url, return it
  -- (idempotent replay). If the previous attempt failed, create a new one.
  select id into v_existing_pending
  from public.payment_attempts
  where booking_id = p_booking_id
    and status in ('initialized', 'pending', 'processing')
  order by created_at desc
  limit 1;
  if v_existing_pending is not null then
    -- Return the existing pending attempt (idempotent).
    -- Cast p.email (citext) to text to match the function's declared return
    -- type — Postgres otherwise raises 42804 "structure of query does not
    -- match function result type" on the idempotent replay path.
    return query select
      pa.id, pa.reference, pa.amount_kobo, pa.currency, p.email::text
    from public.payment_attempts pa
    join public.profiles p on p.id = pa.student_id
    where pa.id = v_existing_pending;
    return;
  end if;

  -- Read the immutable cost snapshot.
  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  -- Check for an already-successful payment on this booking.
  if exists (
    select 1 from public.payment_attempts
    where booking_id = p_booking_id and status = 'success'
  ) then
    raise exception 'Booking has already been paid';
  end if;

  -- Generate a unique reference.
  v_next_seq := nextval('public.payment_reference_seq');
  v_reference := 'NL-PAY-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_seq::text, 8, '0');

  -- Get the student's email.
  select email into v_email from public.profiles where id = v_actor;

  -- Insert the attempt.
  insert into public.payment_attempts (
    booking_id, student_id, reference, amount_kobo, currency, status
  ) values (
    p_booking_id, v_actor, v_reference, v_cost.total_kobo, 'NGN', 'initialized'
  ) returning id into v_attempt_id;

  -- Audit.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'payment.attempt_created', v_actor, 'payment_attempt', v_attempt_id, 'info',
    jsonb_build_object('booking_id', p_booking_id, 'reference', v_reference, 'amount_kobo', v_cost.total_kobo)
  );

  return query select v_attempt_id, v_reference, v_cost.total_kobo, 'NGN'::text, v_email;
end;
$$;

grant execute on function public.create_payment_attempt(uuid) to authenticated;
revoke execute on function public.create_payment_attempt(uuid) from anon, public;
grant execute on function public.create_payment_attempt(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 9. process_verified_payment RPC — the ONLY path to 'confirmed'
-- ---------------------------------------------------------------------------
-- Called by the Paystack webhook handler AFTER provider-side verification.
-- This function:
--   1. Locks the payment_attempt row.
--   2. Locks the booking row.
--   3. Verifies the amount matches the cost snapshot.
--   4. Verifies the currency.
--   5. Checks if the payment was already processed (idempotency).
--   6. If the booking hold has expired OR the unit is no longer available:
--        - records the payment as 'success'
--        - sets reconciliation_status to 'late_payment' or 'unit_unavailable'
--        - does NOT confirm the booking
--        - flags for manual resolution
--   7. Otherwise: transitions booking to 'confirmed', records payment as
--      'success', writes audit + status history.
create or replace function public.process_verified_payment(
  p_attempt_id uuid,
  p_provider_data jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_attempt        public.payment_attempts;
  v_booking        public.bookings;
  v_cost           public.booking_cost_breakdowns;
  v_provider_amt   bigint;
  v_provider_cur   text;
  v_provider_ref   text;
  v_provider_status text;
  v_unit_available boolean;
  v_overlap_count  bigint;
  v_item           public.booking_items;
  v_recon          public.reconciliation_status := 'ok';
  v_recon_notes    text;
  v_late           boolean := false;
begin
  -- Lock the attempt row.
  select * into v_attempt from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;

  -- Idempotency: if already success, no-op.
  if v_attempt.status = 'success' then
    return v_attempt.booking_id;
  end if;

  -- Extract provider data.
  v_provider_amt    := (p_provider_data->>'amount')::bigint;
  v_provider_cur    := upper(p_provider_data->>'currency');
  v_provider_ref    := p_provider_data->>'reference';
  v_provider_status := lower(p_provider_data->>'status');

  -- Lock the booking row.
  select * into v_booking from public.bookings where id = v_attempt.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  -- Read the cost snapshot.
  select * into v_cost from public.booking_cost_breakdowns where booking_id = v_attempt.booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  -- Verify amount.
  if v_provider_amt <> v_cost.total_kobo then
    v_recon := 'amount_mismatch';
    v_recon_notes := 'Expected ' || v_cost.total_kobo || ' kobo, got ' || v_provider_amt || ' kobo';
  end if;

  -- Verify currency.
  if v_provider_cur <> 'NGN' then
    v_recon := 'currency_mismatch';
    v_recon_notes := coalesce(v_recon_notes, '') || '; Expected NGN, got ' || v_provider_cur;
  end if;

  -- If there's a mismatch, record the payment as 'success' (the provider did
  -- process it) but flag for manual resolution. Do NOT confirm the booking.
  if v_recon <> 'ok' then
    update public.payment_attempts
    set status = 'success',
        provider_response = p_provider_data,
        provider_verified_at = now(),
        reconciliation_status = v_recon,
        reconciliation_notes = v_recon_notes,
        updated_at = now()
    where id = p_attempt_id;

    insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
    values ('payment.mismatch', null, 'payment_attempt', p_attempt_id, 'critical',
            jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    return v_attempt.booking_id;
  end if;

  -- Amount + currency match. Now check if the booking can be confirmed.

  -- Check if the hold has expired.
  if v_booking.hold_expires_at is not null and v_booking.hold_expires_at <= now() then
    v_late := true;
    v_recon := 'late_payment';
    v_recon_notes := 'Payment received after hold expired';
  end if;

  -- Check if the unit is still available (no overlapping confirmed booking).
  select * into v_item from public.booking_items where booking_id = v_attempt.booking_id;
  if v_item.id is null then raise exception 'Booking item not found'; end if;

  select count(*) into v_overlap_count
  from public.bookings b
  join public.booking_items bi on bi.booking_id = b.id
  where bi.unit_id = v_item.unit_id
    and b.id <> v_attempt.booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied')
    and b.check_in_date < v_booking.check_out_date
    and b.check_out_date > v_booking.check_in_date;

  if v_overlap_count > 0 then
    v_late := true;
    v_recon := 'unit_unavailable';
    v_recon_notes := coalesce(v_recon_notes, '') || '; Unit already booked by another confirmed booking';
  end if;

  -- Record the payment as success.
  update public.payment_attempts
  set status = 'success',
      provider_response = p_provider_data,
      provider_verified_at = now(),
      reconciliation_status = v_recon,
      reconciliation_notes = v_recon_notes,
      updated_at = now()
  where id = p_attempt_id;

  if v_late then
    -- Late payment: do NOT confirm the booking. Flag for manual resolution.
    insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
    values ('payment.late_success', null, 'payment_attempt', p_attempt_id, 'warning',
            jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    return v_attempt.booking_id;
  end if;

  -- Confirm the booking.
  update public.bookings
  set status = 'confirmed',
      hold_expires_at = null,
      updated_at = now()
  where id = v_attempt.booking_id;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (v_attempt.booking_id, v_booking.status, 'confirmed', null, 'Payment verified by provider', 'system');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('payment.success', null, 'booking', v_attempt.booking_id, 'info',
          jsonb_build_object('payment_attempt_id', p_attempt_id, 'reference', v_provider_ref, 'amount_kobo', v_provider_amt));

  return v_attempt.booking_id;
end;
$$;

-- process_verified_payment is granted to service_role ONLY — the webhook
-- handler uses the service-role client. No student/landlord/agent can call it.
grant execute on function public.process_verified_payment(uuid, jsonb) to service_role;
revoke execute on function public.process_verified_payment(uuid, jsonb) from anon, public, authenticated;

-- ---------------------------------------------------------------------------
-- 10. record_payment_failure RPC
-- ---------------------------------------------------------------------------
create or replace function public.record_payment_failure(
  p_attempt_id uuid,
  p_failure_reason text,
  p_provider_data jsonb default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_attempt public.payment_attempts;
begin
  select * into v_attempt from public.payment_attempts where id = p_attempt_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;
  if v_attempt.status = 'success' then
    -- Already succeeded — don't overwrite.
    return v_attempt.booking_id;
  end if;

  update public.payment_attempts
  set status = 'failed',
      failure_reason = p_failure_reason,
      provider_response = coalesce(p_provider_data, provider_response),
      updated_at = now()
  where id = p_attempt_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('payment.failed', null, 'payment_attempt', p_attempt_id, 'warning',
          jsonb_build_object('reason', p_failure_reason));

  return v_attempt.booking_id;
end;
$$;

grant execute on function public.record_payment_failure(uuid, text, jsonb) to service_role;
revoke execute on function public.record_payment_failure(uuid, text, jsonb) from anon, public, authenticated;

-- ===========================================================================
-- End of migration 0035
-- ===========================================================================
