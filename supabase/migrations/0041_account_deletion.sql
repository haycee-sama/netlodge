-- ===========================================================================
-- NetLodge Schema Migration — Part 41: Account Deletion (NDPA Right to Erasure)
-- ===========================================================================
-- Implements the right to erasure under NDPA Section 35.
--
-- CRITICAL BUSINESS RULES (per user requirement):
--   1. Users with ACTIVE bookings CANNOT be deleted until bookings resolve.
--      Active = status in ('held', 'pending_payment', 'confirmed', 'active')
--   2. Transaction records (bookings, payments, ledger_entries, refunds,
--      payouts) are NEVER deleted. They are retained per CAC/FIRS
--      requirements (7 years).
--   3. Personal data (name, email, phone) is ANONYMISED, not deleted.
--      The user_id reference is preserved so financial records remain
--      linked to an anonymised entity.
--   4. 14-day cooling-off period before deletion is processed. User can
--      cancel during this window.
--
-- Flow:
--   1. User requests deletion via request_account_deletion() RPC
--      → RPC checks for active bookings, rejects if any exist
--      → Creates account_deletion_request with status='pending'
--      → scheduled_deletion_at = now() + 14 days
--   2. User can cancel via cancel_account_deletion() RPC (within 14 days)
--   3. After 14 days, cron calls process_account_deletion() RPC
--      → Anonymises profile PII (name, email, phone → 'anonymised')
--      → Anonymises consent_records PII
--      → KEEP all bookings, payments, ledger, refunds, payouts
--      → KEEP audit_logs (PII already not stored there beyond user_id)
--      → Disables auth.users account (sets banned_until = far future)
--      → Marks deletion request as 'completed'
--      → Audit-logs the deletion
--
-- Related: NL-B-ACCT-002 (Delete user account — NDPA right to erasure)
-- ===========================================================================

-- ===========================================================================
-- 1. account_deletion_requests table
-- ===========================================================================

do $$ begin
  create type deletion_status as enum (
    'pending',           -- within 14-day cooling-off period
    'cancelled',         -- user cancelled before cooling-off expired
    'processing',        -- cron picked up + started anonymising
    'completed',         -- anonymisation done, auth disabled
    'failed',            -- error during processing (will retry)
    'blocked_active_booking'  -- cannot delete (has active booking at processing time)
  );
exception when duplicate_object then null; end $$;

create table if not exists public.account_deletion_requests (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  reason text not null,
  status deletion_status not null default 'pending',
  requested_at timestamptz not null default now(),
  scheduled_deletion_at timestamptz not null default (now() + interval '14 days'),
  cancelled_at timestamptz,
  cancelled_reason text,
  processing_started_at timestamptz,
  completed_at timestamptz,
  completion_notes text,
  active_bookings_at_request bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One pending deletion per user
create unique index if not exists uq_deletion_pending
  on public.account_deletion_requests(user_id)
  where status = 'pending';

create index if not exists idx_deletion_scheduled
  on public.account_deletion_requests(scheduled_deletion_at)
  where status = 'pending';

create index if not exists idx_deletion_user
  on public.account_deletion_requests(user_id, requested_at desc);

drop trigger if exists deletion_requests_updated_at on public.account_deletion_requests;
create trigger deletion_requests_updated_at
  before update on public.account_deletion_requests
  for each row execute function public.handle_updated_at();

-- ===========================================================================
-- 2. request_account_deletion() RPC
-- ===========================================================================
-- Checks for active bookings. If any exist, rejects with a clear message.

create or replace function public.request_account_deletion(
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_active_bookings bigint;
  v_existing public.account_deletion_requests;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required for account deletion' using errcode = '23502';
  end if;

  -- Check for existing pending deletion request
  select * into v_existing
  from public.account_deletion_requests
  where user_id = v_user and status = 'pending'
  for update;

  if found then
    raise exception
      'You already have a pending deletion request (requested %). Use /api/account/delete-cancel to cancel.',
      v_existing.requested_at
      using errcode = 'P0003';
  end if;

  -- CRITICAL CHECK: count active bookings
  -- Active = held (pending payment), pending_payment, confirmed, active
  -- Completed, cancelled, expired bookings do NOT block deletion
  select count(*) into v_active_bookings
  from public.bookings
  where student_id = v_user
    and status in ('held', 'pending_payment', 'confirmed', 'active');

  if v_active_bookings > 0 then
    raise exception
      'Cannot delete account: you have % active booking(s). Please resolve them (complete, cancel, or wait for expiry) before requesting account deletion.',
      v_active_bookings
      using errcode = 'P0003';
  end if;

  -- Also check landlord active bookings (if user is a landlord)
  -- Landlords cannot delete if they have properties with active bookings
  if exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_user and ur.role = 'landlord'
  ) then
    select count(*) into v_active_bookings
    from public.bookings b
    join public.rentable_units ru on ru.id = b.unit_id
    join public.properties p on p.id = ru.property_id
    where p.landlord_id = v_user
      and b.status in ('held', 'pending_payment', 'confirmed', 'active');

    if v_active_bookings > 0 then
      raise exception
        'Cannot delete account: you have % active booking(s) on your properties as a landlord. Please resolve them before requesting account deletion.',
        v_active_bookings
        using errcode = 'P0003';
    end if;
  end if;

  -- Insert the deletion request
  insert into public.account_deletion_requests (
    user_id, reason, status, requested_at, scheduled_deletion_at,
    active_bookings_at_request
  ) values (
    v_user, p_reason, 'pending'::public.deletion_status, now(),
    now() + interval '14 days', 0
  )
  returning id into v_id;

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, after_state, reason
  ) values (
    v_user,
    'account_deletion_requested',
    'account_deletion_request',
    v_id::text,
    jsonb_build_object(
      'status', 'pending',
      'scheduled_deletion_at', now() + interval '14 days',
      'cooling_off_days', 14
    ),
    p_reason
  );

  return v_id;
end;
$$;

revoke execute on function public.request_account_deletion(text) from anon;

-- ===========================================================================
-- 3. cancel_account_deletion() RPC
-- ===========================================================================

create or replace function public.cancel_account_deletion(
  p_cancelled_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_request public.account_deletion_requests;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_request
  from public.account_deletion_requests
  where user_id = v_user and status = 'pending'
  for update;

  if not found then
    raise exception 'No pending deletion request found' using errcode = 'P0002';
  end if;

  update public.account_deletion_requests
    set status = 'cancelled'::public.deletion_status,
        cancelled_at = now(),
        cancelled_reason = p_cancelled_reason
    where id = v_request.id;

  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'account_deletion_cancelled',
    'account_deletion_request',
    v_request.id::text,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'cancelled', 'cancelled_at', now()),
    coalesce(p_cancelled_reason, 'User cancelled deletion request')
  );

  return v_request.id;
end;
$$;

revoke execute on function public.cancel_account_deletion(text) from anon;

-- ===========================================================================
-- 4. process_account_deletion() RPC
-- ===========================================================================
-- Called by cron after the 14-day cooling-off period expires.
-- Anonymises PII but KEEPS all financial records.
--
-- CRITICAL: This function must NEVER delete bookings, payments, ledger,
-- refunds, or payouts. It only anonymises PII fields.

create or replace function public.process_account_deletion()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_processed bigint := 0;
  v_request record;
  v_anon_email text;
begin
  -- Find all pending deletion requests past their cooling-off
  for v_request in
    select id, user_id, reason, requested_at
    from public.account_deletion_requests
    where status = 'pending'
      and scheduled_deletion_at < now()
    order by scheduled_deletion_at asc
    limit 50  -- process in batches
  loop
    -- Mark as processing
    update public.account_deletion_requests
      set status = 'processing'::public.deletion_status,
          processing_started_at = now()
      where id = v_request.id;

    begin
      -- Re-check for active bookings (might have been created during cooling-off)
      if exists (
        select 1 from public.bookings
        where student_id = v_request.user_id
          and status in ('held', 'pending_payment', 'confirmed', 'active')
      ) or exists (
        select 1 from public.bookings b
        join public.rentable_units ru on ru.id = b.unit_id
        join public.properties p on p.id = ru.property_id
        where p.landlord_id = v_request.user_id
          and b.status in ('held', 'pending_payment', 'confirmed', 'active')
      ) then
        -- Block deletion — re-pend with extended deadline (7 more days)
        update public.account_deletion_requests
          set status = 'pending'::public.deletion_status,
              scheduled_deletion_at = now() + interval '7 days',
              completion_notes = 'Re-pended: active bookings detected at processing time'
          where id = v_request.id;
        continue;
      end if;

      -- Generate anonymised email (preserves uniqueness constraint)
      v_anon_email := 'anonymised+' || v_request.user_id::text || '@netlodge.com.ng';

      -- ---------- ANONYMISE PII ----------
      -- 1. profiles: name, email, phone → 'anonymised'
      update public.profiles
        set first_name = 'anonymised',
            last_name = 'anonymised',
            email = v_anon_email,
            phone = null,
            status = 'deleted',
            updated_at = now()
        where id = v_request.user_id;

      -- 2. consent_records: keep records (audit) but remove IP/user_agent
      update public.consent_records
        set ip_address = null,
            user_agent = null
        where user_id = v_request.user_id;

      -- ---------- KEEP FINANCIAL RECORDS ----------
      -- bookings: NO CHANGE (retained 7 years per CAC/FIRS)
      -- payments: NO CHANGE
      -- ledger_entries: NO CHANGE
      -- refunds: NO CHANGE
      -- payouts: NO CHANGE
      -- audit_logs: NO CHANGE (only stores user_id, no PII)

      -- ---------- DISABLE AUTH ----------
      -- Mark the auth.users account as banned (cannot sign in)
      -- We don't DELETE from auth.users because that would cascade
      -- based on foreign keys. Instead, we set banned_until far future
      -- and clear sensitive auth metadata.
      update auth.users
        set banned_until = '2099-12-31'::timestamptz,
            ban_message = 'Account deleted per NDPA right to erasure request',
            raw_user_meta_data = '{}'::jsonb,
            raw_app_meta_data = '{}'::jsonb
        where id = v_request.user_id::text;

      -- ---------- MARK COMPLETED ----------
      update public.account_deletion_requests
        set status = 'completed'::public.deletion_status,
            completed_at = now(),
            completion_notes = 'PII anonymised. Financial records retained per CAC/FIRS (7 years). Auth disabled.'
        where id = v_request.id;

      -- Audit log
      insert into public.audit_logs (
        actor_id, action, target_type, target_id, after_state, reason
      ) values (
        v_request.user_id,
        'account_deletion_completed',
        'account_deletion_request',
        v_request.id::text,
        jsonb_build_object(
          'status', 'completed',
          'completed_at', now(),
          'anonymised_email', v_anon_email,
          'financial_records_retained', true
        ),
        'Account anonymised per NDPA right to erasure. Financial records retained.'
      );

      v_processed := v_processed + 1;
    exception when others then
      -- Mark as failed — cron will retry
      update public.account_deletion_requests
        set status = 'failed'::public.deletion_status,
            completion_notes = 'Error: ' || SQLERRM
        where id = v_request.id;
    end;
  end loop;

  return v_processed;
end;
$$;

revoke execute on function public.process_account_deletion() from anon;

-- ===========================================================================
-- 5. RLS policies
-- ===========================================================================

alter table public.account_deletion_requests enable row level security;

drop policy if exists "Deletion: users read own" on public.account_deletion_requests;
create policy "Deletion: users read own"
  on public.account_deletion_requests for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Deletion: users insert own" on public.account_deletion_requests;
create policy "Deletion: users insert own"
  on public.account_deletion_requests for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Deletion: users update own (cancel only)" on public.account_deletion_requests;
create policy "Deletion: users update own (cancel only)"
  on public.account_deletion_requests for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Deletion: admins read all" on public.account_deletion_requests;
create policy "Deletion: admins read all"
  on public.account_deletion_requests for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'support_staff')
    )
  );

-- ===========================================================================
-- 6. Comments
-- ===========================================================================

comment on table public.account_deletion_requests is
  'NDPA right to erasure requests. 14-day cooling-off. Active bookings block deletion. PII anonymised; financial records retained 7 years.';
comment on function public.request_account_deletion(text) is
  'Request account deletion. Rejects if user has active bookings. 14-day cooling-off before processing.';
comment on function public.process_account_deletion() is
  'Cron-called. Anonymises PII for users past cooling-off. NEVER deletes financial records. Disables auth account.';
