-- Migration 0051: Backfill missing schema items to production
-- These functions + table exist on the test DB but not production.
-- They were created outside the migration system (bootstrap script or manual SQL).

-- 1. landlord_bank_accounts table
create table if not exists public.landlord_bank_accounts (
  id uuid default uuid_generate_v4() not null,
  landlord_id uuid not null,
  account_holder_name text not null,
  bank_code text not null,
  bank_name text not null,
  account_number_masked text not null,
  account_last_four text not null,
  paystack_recipient_code text not null,
  paystack_resolved_name text,
  is_verified boolean default false not null,
  is_active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

CREATE INDEX idx_landlord_bank_accounts_landlord ON public.landlord_bank_accounts USING btree (landlord_id);

-- notify_landlord_of_booking
CREATE OR REPLACE FUNCTION public.notify_landlord_of_booking(p_booking_id uuid, p_payment_reference text, p_amount_kobo bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_landlord_id   uuid;
  v_property_name text;
  v_room_name     text;
  v_student_name  text;
  v_booking_ref   text;
  v_naira         bigint;
begin
  -- Resolve landlord via booking → property
  select p.landlord_id, pr.name, b.reference
    into v_landlord_id, v_property_name, v_booking_ref
    from public.bookings b
    join public.properties pr on pr.id = b.property_id
    join public.profiles p on p.id = pr.landlord_id
    where b.id = p_booking_id;

  if v_landlord_id is null then
    return false;
  end if;

  -- Resolve student name (best-effort)
  select (pr.first_name || ' ' || coalesce(pr.last_name, '')) into v_student_name
    from public.bookings b
    join public.profiles pr on pr.id = b.student_id
    where b.id = p_booking_id;
  v_student_name := coalesce(nullif(trim(v_student_name), ''), 'A student');

  -- Resolve room name (best-effort; bookings may or may not have a room_id).
  -- Wrapped in a subselect so a missing room_id column or FK doesn't fail.
  begin
    select r.name into v_room_name
      from public.bookings b
      join public.rooms r on r.id = b.room_id
      where b.id = p_booking_id;
  exception when others then
    v_room_name := null;
  end;

  v_naira := round(p_amount_kobo / 100.0);

  perform public.create_notification(
    p_user_id := v_landlord_id,
    p_type    := 'booking_received'::public.notification_type,
    p_title   := 'New booking received',
    p_body    := coalesce(
      v_student_name || ' booked ' ||
      coalesce('room ' || v_room_name || ' at ', '') ||
      coalesce(v_property_name, 'your property') || '. ' ||
      'Payment ' || p_payment_reference || ' confirmed. ' ||
      'Booking reference: ' || v_booking_ref || '.',
      'A student booked your property.'
    ),
    p_href    := '/landlord/bookings/' || p_booking_id::text
  );

  return true;
end;
$function$;


-- rls_auto_enable
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;


-- schedule_payout_for_payment
CREATE OR REPLACE FUNCTION public.schedule_payout_for_payment(p_payment_id uuid, p_actor_email text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_payment        public.payments%rowtype;
  v_booking        public.bookings%rowtype;
  v_property_id    uuid;
  v_landlord_id    uuid;
  v_commission_pct numeric;     -- e.g. 5.5 (percent, not decimal)
  v_delay_hours    integer;
  v_platform_fee   bigint;
  v_paystack_fee   bigint;
  v_net            bigint;
  v_payout_ref     text;
  v_existing       uuid;
  v_bank_mask      text;
  v_recipient_code text;
begin
  -- Lock the payment row
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then
    return 'payment_not_found';
  end if;

  -- Idempotency: if a payout already exists for this payment's booking, no-op
  select id into v_existing from public.payouts where booking_id = v_payment.booking_id limit 1;
  if found then
    return 'payout_already_exists';
  end if;

  -- Only schedule payouts for successful payments
  if v_payment.status <> 'successful' or not v_payment.confirmed_by_backend then
    return 'payment_not_confirmed';
  end if;

  -- Fetch the booking (to get the property → landlord)
  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  if not found then
    return 'booking_not_found';
  end if;

  -- Resolve landlord_id through the property
  select id, landlord_id into v_property_id, v_landlord_id
    from public.properties where id = v_booking.property_id;
  if v_landlord_id is null then
    return 'landlord_not_found';
  end if;

  -- Load commission rate + delay hours from platform_settings key/value store
  select cast(value as numeric) into v_commission_pct
    from public.platform_settings where key = 'commission.default_rate';
  if v_commission_pct is null then
    v_commission_pct := 5.5;  -- safe fallback
  end if;

  begin
    select cast(value as integer) into v_delay_hours
      from public.platform_settings where key = 'payout.delay_hours';
  exception when others then
    v_delay_hours := 24;
  end;
  if v_delay_hours is null then
    v_delay_hours := 24;
  end if;

  -- Compute fees in integer kobo
  -- commission is a percentage (e.g. 5.5 = 5.5%)
  v_platform_fee := round(v_payment.amount_kobo * v_commission_pct / 100.0);
  v_paystack_fee := coalesce(v_payment.paystack_fee_kobo, v_payment.fee_kobo, 0);
  v_net := v_payment.amount_kobo - v_platform_fee - v_paystack_fee;
  if v_net < 0 then
    v_net := 0;
  end if;

  -- Generate a unique payout reference (also serves as Paystack transfer
  -- idempotency key — see AUD-009)
  v_payout_ref := 'NLG-PAYOUT-' || upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));

  -- Look up the landlord's active verified bank account (if any)
  select account_number_masked, paystack_recipient_code
    into v_bank_mask, v_recipient_code
    from public.landlord_bank_accounts
    where landlord_id = v_landlord_id
      and is_active = true
      and is_verified = true
    limit 1;

  -- Insert the payout row
  insert into public.payouts (
    reference, landlord_id, booking_id,
    gross_kobo, platform_fee_kobo, net_kobo,
    status, bank_account_masked, scheduled_for,
    eligibility_flags
  ) values (
    v_payout_ref, v_landlord_id, v_booking.id,
    v_payment.amount_kobo, v_platform_fee, v_net,
    'scheduled',
    coalesce(v_bank_mask, 'PENDING_VERIFICATION'),
    now() + (v_delay_hours || ' hours')::interval,
    case when v_recipient_code is null then array['missing_bank_account'] else array[]::text[] end
  )
  on conflict (reference) do nothing
  returning id into v_existing;

  if v_existing is null then
    -- Conflict on reference — extremely rare. Treat as already scheduled.
    return 'payout_already_exists';
  end if;

  -- Record audit
  perform public.record_audit(
    p_actor_id    := null,
    p_actor_email := coalesce(p_actor_email, 'system.schedule_payout@system.netlodge.com'),
    p_actor_role  := 'super_admin'::public.user_role,
    p_category    := 'payout'::public.audit_category,
    p_action      := 'payout.scheduled',
    p_resource_type := 'payout',
    p_resource_id := v_existing::text,
    p_summary     := format('Scheduled payout %s for landlord %s: gross=₦%s, platform_fee=₦%s, paystack_fee=₦%s, net=₦%s',
                            v_payout_ref, v_landlord_id,
                            v_payment.amount_kobo, v_platform_fee, v_paystack_fee, v_net),
    p_severity    := 'info'::public.audit_severity
  );

  return 'scheduled';
end;
$function$;


-- set_updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;


-- update_platform_setting
CREATE OR REPLACE FUNCTION public.update_platform_setting(p_key text, p_value text, p_actor_email text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller_id    uuid := auth.uid();
  v_is_finance  boolean := false;
  v_is_super    boolean := false;
  v_old_value    text;
begin
  if v_caller_id is null then
    raise exception 'Not authenticated';
  end if;

  select public.has_role(v_caller_id, 'finance_admin') into v_is_finance;
  select public.has_role(v_caller_id, 'super_admin') into v_is_super;
  if not (v_is_finance or v_is_super) then
    raise exception 'Not authorized: finance_admin or super_admin role required';
  end if;

  select value into v_old_value from public.platform_settings where key = p_key;
  if not found then
    raise exception 'Setting % not found', p_key;
  end if;

  update public.platform_settings set
    value = p_value,
    updated_at = now(),
    updated_by = v_caller_id
  where key = p_key;

  perform public.record_audit(
    p_actor_id    := v_caller_id,
    p_actor_email := coalesce(p_actor_email, (select email from public.profiles where id = v_caller_id), 'unknown@netlodge.test'),
    p_actor_role  := case when v_is_super then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
    p_category    := 'configuration'::public.audit_category,
    p_action      := 'platform_setting.updated',
    p_resource_type := 'platform_setting',
    p_resource_id := p_key,
    p_summary     := format('Updated platform setting %s: "%s" → "%s"', p_key, v_old_value, p_value),
    p_severity    := 'critical'::public.audit_severity
  );

  return true;
end;
$function$;


-- verify_landlord_bank_account
CREATE OR REPLACE FUNCTION public.verify_landlord_bank_account(p_bank_account_id uuid, p_paystack_resolved_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_account public.landlord_bank_accounts%rowtype;
  v_caller  uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_account from public.landlord_bank_accounts where id = p_bank_account_id for update;
  if not found then
    raise exception 'Bank account not found';
  end if;

  if v_account.landlord_id <> v_caller then
    raise exception 'Not authorized: you can only verify your own bank account';
  end if;

  if v_account.is_verified then
    return true; -- idempotent
  end if;

  update public.landlord_bank_accounts set
    is_verified = true,
    paystack_resolved_name = p_paystack_resolved_name
  where id = p_bank_account_id;

  perform public.record_audit(
    p_actor_id    := v_caller,
    p_actor_email := coalesce((select email from public.profiles where id = v_caller), 'unknown@netlodge.test'),
    p_actor_role  := 'landlord'::public.user_role,
    p_category    := 'finance'::public.audit_category,
    p_action      := 'landlord_bank_account.verified',
    p_resource_type := 'landlord_bank_account',
    p_resource_id := p_bank_account_id::text,
    p_summary     := format('Landlord %s verified bank account %s (resolved name: %s)',
                            v_caller, p_bank_account_id, p_paystack_resolved_name),
    p_severity    := 'info'::public.audit_severity
  );

  return true;
end;
$function$;


-- Triggers using set_updated_at
drop trigger if exists trg_landlord_bank_accounts_updated_at on public.landlord_bank_accounts;
create trigger trg_landlord_bank_accounts_updated_at before update on public.landlord_bank_accounts for each row execute function public.set_updated_at();

-- RLS on landlord_bank_accounts
alter table public.landlord_bank_accounts enable row level security;
drop policy if exists "Bank accounts: landlord reads own" on public.landlord_bank_accounts;
create policy "Bank accounts: landlord reads own" on public.landlord_bank_accounts for select to authenticated using (landlord_id = auth.uid());
drop policy if exists "Bank accounts: landlord inserts own" on public.landlord_bank_accounts;
create policy "Bank accounts: landlord inserts own" on public.landlord_bank_accounts for insert to authenticated with check (landlord_id = auth.uid());
drop policy if exists "Bank accounts: landlord updates own" on public.landlord_bank_accounts;
create policy "Bank accounts: landlord updates own" on public.landlord_bank_accounts for update to authenticated using (landlord_id = auth.uid()) with check (landlord_id = auth.uid());

NOTIFY pgrst, 'reload schema';
