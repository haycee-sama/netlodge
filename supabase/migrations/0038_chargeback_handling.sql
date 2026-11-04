-- ===========================================================================
-- NetLodge Schema Migration — Part 38: Chargeback Handling
-- ===========================================================================
-- Implements the chargeback webhook handler backend.
--
-- When Paystack receives a chargeback from a student's bank, Paystack sends
-- a webhook to /api/paystack/chargeback-webhook. This migration adds the
-- RPC that atomically processes the chargeback:
--
--   1. Looks up the payment by reference (gateway_reference OR reference)
--   2. Verifies the payment is in a reversible state (successful or refunded)
--   3. Transitions payment.status → 'reversed'
--   4. If a payout exists for this booking:
--      - If settled: reverses it (payout.status → 'reversed')
--        and creates a payout_reversal ledger entry
--      - If scheduled/in_flight/pending: cancels it (status → 'reversed')
--   5. Creates an 'adjustment' ledger entry for the chargeback itself
--   6. Auto-creates a dispute case (status = 'open') for finance_admin
--      investigation
--   7. Audit-logs the entire flow
--   8. All atomic — rolls back on any error
--
-- Schema notes:
--   - payments table has `gateway_reference` (Paystack's reference) and
--     `reference` (NetLodge internal reference). Look up by either.
--   - payments has no `metadata` or `updated_at` columns; status change
--     is recorded in audit_logs + the ledger entry description.
--   - ledger_entries uses `debit_kobo` and `credit_kobo` (separate columns),
--     not a single amount field.
--   - payouts has `net_kobo` (landlord's net payout), `gross_kobo`,
--     `platform_fee_kobo`. Use `net_kobo` for the reversal ledger entry.
--
-- Related user stories:
--   NL-G-PAYOUT-002 — Reverse settled payout (chargeback)
-- ===========================================================================

-- ===========================================================================
-- 1. process_chargeback() RPC
-- ===========================================================================

create or replace function public.process_chargeback(
  p_payment_reference text,
  p_paystack_charge_id text,
  p_reason text default null,
  p_metadata jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_payout public.payouts;
  v_booking public.bookings;
  v_user uuid := auth.uid();
  v_dispute_id uuid;
  v_counter_ledger_id uuid;
  v_payout_reversal_ledger_id uuid;
  v_payout_reversed boolean := false;
  v_landlord_id uuid;
  v_amount_ngn text;
begin
  -- ---------- Load payment by reference (FOR UPDATE lock) ----------
  -- Paystack sends the transaction reference in the webhook. This is
  -- stored in either `gateway_reference` or `reference` (NetLodge may
  -- generate its own reference on initiation, but Paystack's callback
  -- uses the gateway reference).
  select * into v_payment
  from public.payments
  where gateway_reference = p_payment_reference
     or reference = p_payment_reference
  for update;

  if not found then
    raise exception 'Payment not found for reference: %', p_payment_reference
      using errcode = 'P0002';
  end if;

  -- ---------- Validate state ----------
  if v_payment.status not in ('successful', 'refunded') then
    raise exception 'Cannot process chargeback for payment with status: %',
      v_payment.status using errcode = 'P0003';
  end if;

  -- ---------- Load the booking ----------
  select * into v_booking
  from public.bookings
  where id = v_payment.booking_id
  for update;

  -- ---------- Resolve landlord_id for the dispute record ----------
  select p.landlord_id into v_landlord_id
  from public.properties p
  join public.rentable_units ru on ru.property_id = p.id
  where ru.id = v_booking.unit_id;

  if v_landlord_id is null then
    raise exception 'Could not resolve landlord for booking %', v_booking.id
      using errcode = 'P0002';
  end if;

  -- ---------- Convert amount to NGN string for the dispute description ----------
  v_amount_ngn := (v_payment.amount_kobo / 100)::text;

  -- ---------- Transition payment to 'reversed' ----------
  update public.payments
    set status = 'reversed'::public.payment_status,
        failure_reason = 'Chargeback received. Charge ID: ' || p_paystack_charge_id ||
                         '. Reason: ' || coalesce(p_reason, 'not specified')
    where id = v_payment.id;

  -- ---------- Create adjustment ledger entry (the chargeback itself) ----------
  -- Debit the platform (money clawed back from merchant account)
  insert into public.ledger_entries (
    entry_type, reference, booking_id, payment_id,
    debit_kobo, credit_kobo, description, created_by
  ) values (
    'adjustment'::public.ledger_entry_type,
    'CHARGEBACK-' || p_paystack_charge_id,
    v_payment.booking_id,
    v_payment.id,
    v_payment.amount_kobo,  -- debited from platform
    0,                       -- nothing credited
    'Chargeback received from Paystack (charge ID: ' || p_paystack_charge_id ||
    '). Reason: ' || coalesce(p_reason, 'not specified') ||
    '. Payment ' || v_payment.reference || ' reversed.',
    v_user
  )
  returning id into v_counter_ledger_id;

  -- ---------- Handle payout reversal ----------
  select * into v_payout
  from public.payouts
  where booking_id = v_payment.booking_id
  order by created_at desc
  limit 1
  for update;

  if found then
    if v_payout.status = 'settled' then
      -- Reverse the settled payout
      update public.payouts
        set status = 'reversed'::public.payout_status,
            reversal_reason = 'Chargeback ' || p_paystack_charge_id
        where id = v_payout.id;

      -- Counter-ledger entry: debit the landlord (claw back the payout)
      insert into public.ledger_entries (
        entry_type, reference, booking_id, payout_id,
        debit_kobo, credit_kobo, description, created_by
      ) values (
        'payout_reversal'::public.ledger_entry_type,
        'POREV-' || p_paystack_charge_id,
        v_payment.booking_id,
        v_payout.id,
        v_payout.net_kobo,  -- debited from landlord
        0,
        'Payout reversed due to chargeback. Original net payout: ' ||
        (v_payout.net_kobo / 100)::text || ' NGN. Landlord debited.',
        v_user
      )
      returning id into v_payout_reversal_ledger_id;

      v_payout_reversed := true;

    elsif v_payout.status in ('scheduled', 'in_flight', 'pending') then
      -- Cancel the in-flight payout
      update public.payouts
        set status = 'reversed'::public.payout_status,
            reversal_reason = 'Cancelled due to chargeback ' || p_paystack_charge_id
        where id = v_payout.id;

      v_payout_reversed := true;
    end if;
  end if;

  -- ---------- Auto-create a dispute case ----------
  insert into public.disputes (
    reference, booking_id, student_id, landlord_id,
    subject, description, status, amount_kobo
  ) values (
    'CBK-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(p_paystack_charge_id from 1 for 8)),
    v_payment.booking_id,
    v_booking.student_id,
    v_landlord_id,
    'Chargeback received: ' || coalesce(p_reason, 'Bank-initiated dispute'),
    'Paystack chargeback received for payment ' || v_payment.reference ||
    '. Charge ID: ' || p_paystack_charge_id ||
    '. Amount: ' || v_amount_ngn || ' NGN.' ||
    ' Payout ' || case when v_payout_reversed then 'was reversed/cancelled' else 'was not yet made' end ||
    '. Finance admin should investigate and decide whether to contest with evidence.',
    'open'::public.dispute_status,
    v_payment.amount_kobo
  )
  returning id into v_dispute_id;

  -- Insert initial dispute transition (action = 'filed')
  insert into public.dispute_transitions (
    dispute_id, actor_id, action, to_status, reason, metadata
  ) values (
    v_dispute_id,
    v_user,
    'filed',
    'open'::public.dispute_status,
    'Auto-created by chargeback webhook',
    jsonb_build_object(
      'payment_reference', p_payment_reference,
      'paystack_charge_id', p_paystack_charge_id,
      'payout_reversed', v_payout_reversed,
      'counter_ledger_id', v_counter_ledger_id,
      'payout_reversal_ledger_id', v_payout_reversal_ledger_id
    )
  );

  -- ---------- Audit log ----------
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'chargeback_processed',
    'payment',
    v_payment.id::text,
    jsonb_build_object(
      'payment_status', v_payment.status::text,
      'payout_status', v_payout.status::text
    ),
    jsonb_build_object(
      'payment_status', 'reversed',
      'payout_status', case when v_payout_reversed then 'reversed' else v_payout.status::text end,
      'dispute_id', v_dispute_id,
      'counter_ledger_id', v_counter_ledger_id,
      'payout_reversal_ledger_id', v_payout_reversal_ledger_id,
      'paystack_charge_id', p_paystack_charge_id
    ),
    coalesce(p_reason, 'Chargeback from bank')
  );

  return v_dispute_id;
end;
$$;

revoke execute on function public.process_chargeback(text, text, text, jsonb) from anon;

-- ===========================================================================
-- 2. Index on gateway_reference (for fast webhook lookup)
-- ===========================================================================

create index if not exists idx_payments_gateway_reference
  on public.payments(gateway_reference)
  where gateway_reference is not null;

-- ===========================================================================
-- 3. Comment
-- ===========================================================================

comment on function public.process_chargeback(text, text, text, jsonb) is
  'Atomically process a Paystack chargeback: reverse payment, reverse/cancel payout, create counter-ledger entries, auto-create dispute case, audit-log. Called by /api/paystack/chargeback-webhook after HMAC signature verification.';
