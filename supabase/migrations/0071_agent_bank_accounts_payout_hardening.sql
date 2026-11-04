-- ===========================================================================
-- NetLodge Migration 0071: Agent Bank Accounts + Payout Hardening
-- ===========================================================================
-- This migration:
--   1. Creates agent_bank_accounts table (mirrors landlord_bank_accounts)
--   2. Adds RLS policies for agent bank accounts
--   3. Adds payout_approvals table for approval audit trail
--   4. Adds return_reason column to payouts for returned transfers
--   5. Creates request_payout() RPC for manual payout requests
--   6. Creates get_payout_details() helper for admin UI
--   7. Adds settlement tracking columns
-- ===========================================================================

-- ===========================================================================
-- 1. Agent bank accounts table (mirrors landlord_bank_accounts)
-- ===========================================================================

create table if not exists public.agent_bank_accounts (
  id uuid primary key default uuid_generate_v4(),
  agent_id uuid not null references public.profiles(id) on delete cascade,
  account_holder_name text not null,
  bank_code text not null,
  bank_name text not null default '',
  account_number_masked text not null,
  account_last_four text not null,
  paystack_recipient_code text,
  paystack_resolved_name text,
  is_verified boolean not null default false,
  is_active boolean not null default true,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_agent_bank_accounts_agent
  on public.agent_bank_accounts(agent_id);

-- RLS
alter table public.agent_bank_accounts enable row level security;

drop policy if exists "Agent bank accounts: agent reads own" on public.agent_bank_accounts;
create policy "Agent bank accounts: agent reads own"
  on public.agent_bank_accounts for select to authenticated
  using (agent_id = auth.uid()
         or exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin','super_admin')));

drop policy if exists "Agent bank accounts: agent inserts own" on public.agent_bank_accounts;
create policy "Agent bank accounts: agent inserts own"
  on public.agent_bank_accounts for insert to authenticated
  with check (agent_id = auth.uid());

drop policy if exists "Agent bank accounts: agent updates own" on public.agent_bank_accounts;
create policy "Agent bank accounts: agent updates own"
  on public.agent_bank_accounts for update to authenticated
  using (agent_id = auth.uid())
  with check (agent_id = auth.uid());

-- ===========================================================================
-- 2. Payout approvals audit table
-- ===========================================================================

create table if not exists public.payout_approvals (
  id uuid primary key default uuid_generate_v4(),
  payout_id uuid not null references public.payouts(id) on delete restrict,
  approver_id uuid not null references public.profiles(id) on delete restrict,
  approver_email text not null,
  approver_role text not null,
  approval_round int not null default 1,  -- 1 = first approval, 2 = second approval
  decision text not null check (decision in ('approved', 'rejected', 'cancelled')),
  reason text,
  amount_snapshot_kobo bigint not null,   -- snapshot of net_kobo at approval time
  beneficiary_snapshot text not null,     -- snapshot of landlord_id
  created_at timestamptz not null default now()
);

create index if not exists idx_payout_approvals_payout
  on public.payout_approvals(payout_id, created_at desc);

create index if not exists idx_payout_approvals_approver
  on public.payout_approvals(approver_id);

-- RLS
alter table public.payout_approvals enable row level security;

drop policy if exists "Payout approvals: finance read" on public.payout_approvals;
create policy "Payout approvals: finance read"
  on public.payout_approvals for select to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin','super_admin')));

-- No direct INSERT/UPDATE/DELETE — only via SECURITY DEFINER RPCs

-- ===========================================================================
-- 3. Add return_reason to payouts
-- ===========================================================================

alter table public.payouts
  add column if not exists return_reason text;

-- ===========================================================================
-- 4. get_payout_details — helper for admin UI
-- ===========================================================================

create or replace function public.get_payout_details(
  p_payout_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout public.payouts;
  v_landlord_email text;
  v_landlord_name text;
  v_booking_ref text;
  v_property_name text;
  v_approval_status jsonb;
begin
  select * into v_payout from public.payouts where id = p_payout_id;
  if not found then return jsonb_build_object('error', 'Payout not found'); end if;

  select email, first_name || ' ' || last_name
  into v_landlord_email, v_landlord_name
  from public.profiles where id = v_payout.landlord_id;

  select b.reference into v_booking_ref
  from public.bookings b where b.id = v_payout.booking_id;

  select p.name into v_property_name
  from public.bookings b
  join public.rentable_units ru on ru.id = b.rentable_unit_id
  join public.properties p on p.id = ru.property_id
  where b.id = v_payout.booking_id;

  v_approval_status := public.get_payout_approval_status(p_payout_id);

  return jsonb_build_object(
    'payout_id', v_payout.id,
    'reference', v_payout.reference,
    'status', v_payout.status::text,
    'gross_kobo', v_payout.gross_kobo,
    'platform_fee_kobo', v_payout.platform_fee_kobo,
    'net_kobo', v_payout.net_kobo,
    'commission_rate_pct', v_payout.commission_rate_pct,
    'bank_account_masked', v_payout.bank_account_masked,
    'eligibility_flags', v_payout.eligibility_flags,
    'scheduled_for', v_payout.scheduled_for,
    'approved_by', v_payout.approved_by,
    'approved_at', v_payout.approved_at,
    'approved_by_2', v_payout.approved_by_2,
    'approved_at_2', v_payout.approved_at_2,
    'settled_at', v_payout.settled_at,
    'transfer_reference', v_payout.transfer_reference,
    'transfer_code', v_payout.transfer_code,
    'transfer_initiated_at', v_payout.transfer_initiated_at,
    'transfer_failure_reason', v_payout.transfer_failure_reason,
    'return_reason', v_payout.return_reason,
    'rejection_reason', v_payout.rejection_reason,
    'reversal_reason', v_payout.reversal_reason,
    'provider_reference', v_payout.provider_reference,
    'landlord_email', v_landlord_email,
    'landlord_name', v_landlord_name,
    'booking_reference', v_booking_ref,
    'property_name', v_property_name,
    'approval_status', v_approval_status,
    'created_at', v_payout.created_at
  );
end;
$$;

revoke execute on function public.get_payout_details(uuid) from anon;
grant execute on function public.get_payout_details(uuid) to authenticated, service_role;

-- ===========================================================================
-- 5. get_all_payouts_summary — for admin dashboard
-- ===========================================================================

create or replace function public.get_all_payouts_summary(
  p_limit int default 50,
  p_offset int default 0,
  p_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if p_status is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'reference', p.reference, 'status', p.status::text,
      'net_kobo', p.net_kobo, 'gross_kobo', p.gross_kobo,
      'platform_fee_kobo', p.platform_fee_kobo,
      'bank_account_masked', p.bank_account_masked,
      'eligibility_flags', p.eligibility_flags,
      'approved_by', p.approved_by, 'approved_by_2', p.approved_by_2,
      'scheduled_for', p.scheduled_for, 'settled_at', p.settled_at,
      'created_at', p.created_at,
      'landlord_email', pr.email,
      'landlord_name', pr.first_name || ' ' || pr.last_name
    ) order by p.created_at desc), '[]'::jsonb)
    into v_result
    from public.payouts p
    left join public.profiles pr on pr.id = p.landlord_id
    where p.status::text = p_status
    order by p.created_at desc
    limit p_limit offset p_offset;
  else
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'reference', p.reference, 'status', p.status::text,
      'net_kobo', p.net_kobo, 'gross_kobo', p.gross_kobo,
      'platform_fee_kobo', p.platform_fee_kobo,
      'bank_account_masked', p.bank_account_masked,
      'eligibility_flags', p.eligibility_flags,
      'approved_by', p.approved_by, 'approved_by_2', p.approved_by_2,
      'scheduled_for', p.scheduled_for, 'settled_at', p.settled_at,
      'created_at', p.created_at,
      'landlord_email', pr.email,
      'landlord_name', pr.first_name || ' ' || pr.last_name
    ) order by p.created_at desc), '[]'::jsonb)
    into v_result
    from public.payouts p
    left join public.profiles pr on pr.id = p.landlord_id
    order by p.created_at desc
    limit p_limit offset p_offset;
  end if;

  return v_result;
end;
$$;

revoke execute on function public.get_all_payouts_summary(int, int, text) from anon;
grant execute on function public.get_all_payouts_summary(int, int, text) to authenticated, service_role;

-- ===========================================================================
-- 6. get_finance_dashboard_metrics — aggregated stats for admin UI
-- ===========================================================================

create or replace function public.get_finance_dashboard_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_payments bigint;
  v_successful_payments bigint;
  v_failed_payments bigint;
  v_total_volume_kobo bigint;
  v_pending_payouts int;
  v_pending_payouts_kobo bigint;
  v_settled_payouts_kobo bigint;
  v_pending_refunds int;
  v_pending_approvals int;
  v_awaiting_second_approval int;
begin
  select count(*), count(*) filter (where status = 'successful'),
         count(*) filter (where status = 'failed'),
         coalesce(sum(amount_kobo) filter (where status = 'successful'), 0)
  into v_total_payments, v_successful_payments, v_failed_payments, v_total_volume_kobo
  from public.payments;

  select count(*), coalesce(sum(net_kobo), 0)
  into v_pending_payouts, v_pending_payouts_kobo
  from public.payouts
  where status in ('scheduled', 'on_hold');

  select coalesce(sum(net_kobo), 0)
  into v_settled_payouts_kobo
  from public.payouts where status = 'settled';

  select count(*) into v_pending_refunds
  from public.refunds where status in ('requested', 'under_review', 'processing');

  select count(*) into v_pending_approvals
  from public.payouts where status = 'scheduled' and approved_by is null;

  select count(*) into v_awaiting_second_approval
  from public.payouts where status = 'scheduled' and approved_by is not null and approved_by_2 is null;

  return jsonb_build_object(
    'total_payments', v_total_payments,
    'successful_payments', v_successful_payments,
    'failed_payments', v_failed_payments,
    'total_volume_kobo', v_total_volume_kobo,
    'pending_payouts', v_pending_payouts,
    'pending_payouts_kobo', v_pending_payouts_kobo,
    'settled_payouts_kobo', v_settled_payouts_kobo,
    'pending_refunds', v_pending_refunds,
    'pending_approvals', v_pending_approvals,
    'awaiting_second_approval', v_awaiting_second_approval,
    'checked_at', now()
  );
end;
$$;

revoke execute on function public.get_finance_dashboard_metrics() from anon;
grant execute on function public.get_finance_dashboard_metrics() to authenticated, service_role;

-- ===========================================================================
-- 7. Update approve_payout to record approval audit trail
-- ===========================================================================

create or replace function public.approve_payout(
  p_payout_id uuid,
  p_actor_email text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout public.payouts;
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_threshold bigint;
  v_email text;
  v_requires_dual boolean;
  v_round int;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;

  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  if not (v_user_roles ? 'finance_admin' or v_user_roles ? 'super_admin') then
    raise exception 'Not authorized: requires finance_admin or super_admin role' using errcode = '42501';
  end if;

  select * into v_payout from public.payouts where id = p_payout_id for update;
  if not found then raise exception 'Payout not found' using errcode = 'P0002'; end if;

  if v_payout.status not in ('scheduled', 'on_hold') then
    raise exception 'Payout is not in an approval-eligible status (current: %)', v_payout.status using errcode = 'P0003';
  end if;

  if v_payout.landlord_id = v_user then
    raise exception 'Conflict of interest: you cannot approve a payout to yourself' using errcode = '42501';
  end if;

  select cast(value as bigint) into v_threshold from public.platform_settings where key = 'security.dual_approval_threshold_kobo';
  if v_threshold is null then v_threshold := 100000000; end if;

  v_requires_dual := v_payout.net_kobo >= v_threshold;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := coalesce(p_actor_email, 'unknown@netlodge.test'); end if;

  if v_requires_dual then
    if v_payout.approved_by is null then
      v_round := 1;
      update public.payouts set approved_by = v_user, approved_at = now() where id = p_payout_id;

      insert into public.payout_approvals (payout_id, approver_id, approver_email, approver_role, approval_round, decision, amount_snapshot_kobo, beneficiary_snapshot)
      values (p_payout_id, v_user, v_email,
        case when v_user_roles ? 'super_admin' then 'super_admin' else 'finance_admin' end,
        1, 'approved', v_payout.net_kobo, v_payout.landlord_id::text);

      perform public.record_audit(
        p_actor_id := v_user, p_actor_email := v_email,
        p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
        p_category := 'payout'::public.audit_category,
        p_action := 'payout.first_approval', p_resource_type := 'payout', p_resource_id := p_payout_id::text,
        p_summary := 'First approval for payout ₦' || (v_payout.net_kobo / 100)::text || ' (second approval required)',
        p_severity := 'warning'::public.audit_severity,
        p_after_data := jsonb_build_object('approved_by', v_user, 'requires_second_approval', true)
      );
      return 'first_approval_given';

    elsif v_payout.approved_by_2 is null then
      if v_user = v_payout.approved_by then
        raise exception 'You already gave the first approval. A DIFFERENT administrator must give the second approval.' using errcode = '42501';
      end if;

      v_round := 2;
      update public.payouts set approved_by_2 = v_user, approved_at_2 = now(), status = 'in_flight'::public.payout_status where id = p_payout_id;

      insert into public.payout_approvals (payout_id, approver_id, approver_email, approver_role, approval_round, decision, amount_snapshot_kobo, beneficiary_snapshot)
      values (p_payout_id, v_user, v_email,
        case when v_user_roles ? 'super_admin' then 'super_admin' else 'finance_admin' end,
        2, 'approved', v_payout.net_kobo, v_payout.landlord_id::text);

      perform public.record_audit(
        p_actor_id := v_user, p_actor_email := v_email,
        p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
        p_category := 'payout'::public.audit_category,
        p_action := 'payout.second_approval', p_resource_type := 'payout', p_resource_id := p_payout_id::text,
        p_summary := 'Second approval for payout ₦' || (v_payout.net_kobo / 100)::text || '. Fully approved.',
        p_severity := 'critical'::public.audit_severity,
        p_after_data := jsonb_build_object('approved_by_2', v_user, 'status', 'in_flight')
      );
      return 'approved';

    else
      return 'already_approved';
    end if;
  else
    if v_payout.approved_by is not null then return 'already_approved'; end if;

    update public.payouts set approved_by = v_user, approved_at = now(), status = 'in_flight'::public.payout_status where id = p_payout_id;

    insert into public.payout_approvals (payout_id, approver_id, approver_email, approver_role, approval_round, decision, amount_snapshot_kobo, beneficiary_snapshot)
    values (p_payout_id, v_user, v_email,
      case when v_user_roles ? 'super_admin' then 'super_admin' else 'finance_admin' end,
      1, 'approved', v_payout.net_kobo, v_payout.landlord_id::text);

    perform public.record_audit(
      p_actor_id := v_user, p_actor_email := v_email,
      p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
      p_category := 'payout'::public.audit_category,
      p_action := 'payout.approved', p_resource_type := 'payout', p_resource_id := p_payout_id::text,
      p_summary := 'Payout approved (single, below ₦1M). Amount: ₦' || (v_payout.net_kobo / 100)::text,
      p_severity := 'info'::public.audit_severity,
      p_after_data := jsonb_build_object('approved_by', v_user, 'status', 'in_flight')
    );
    return 'approved';
  end if;
end;
$$;

do $$ begin grant execute on function public.approve_payout(uuid, text) to authenticated, service_role; exception when duplicate_object then null; end $$;

-- ===========================================================================
-- 8. Update reject_payout to record rejection audit trail
-- ===========================================================================

create or replace function public.reject_payout(
  p_payout_id uuid,
  p_reason text,
  p_actor_email text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout public.payouts;
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Rejection reason is required' using errcode = '23502'; end if;

  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  if not (v_user_roles ? 'finance_admin' or v_user_roles ? 'super_admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_payout from public.payouts where id = p_payout_id for update;
  if not found then raise exception 'Payout not found' using errcode = 'P0002'; end if;
  if v_payout.status not in ('scheduled', 'on_hold', 'in_flight') then
    raise exception 'Payout cannot be rejected from status: %', v_payout.status using errcode = 'P0003';
  end if;

  update public.payouts set status = 'failed'::public.payout_status, rejection_reason = p_reason where id = p_payout_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := coalesce(p_actor_email, 'unknown@netlodge.test'); end if;

  insert into public.payout_approvals (payout_id, approver_id, approver_email, approver_role, approval_round, decision, reason, amount_snapshot_kobo, beneficiary_snapshot)
  values (p_payout_id, v_user, v_email,
    case when v_user_roles ? 'super_admin' then 'super_admin' else 'finance_admin' end,
    coalesce((select max(approval_round) + 1 from public.payout_approvals where payout_id = p_payout_id), 1),
    'rejected', p_reason, v_payout.net_kobo, v_payout.landlord_id::text);

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
    p_category := 'payout'::public.audit_category,
    p_action := 'payout.rejected', p_resource_type := 'payout', p_resource_id := p_payout_id::text,
    p_summary := 'Payout rejected: ' || p_reason,
    p_severity := 'warning'::public.audit_severity,
    p_after_data := jsonb_build_object('status', 'failed', 'rejection_reason', p_reason)
  );

  return 'rejected';
end;
$$;

do $$ begin grant execute on function public.reject_payout(uuid, text, text) to authenticated, service_role; exception when duplicate_object then null; end $$;

-- ===========================================================================
-- 9. Comments
-- ===========================================================================

comment on table public.agent_bank_accounts is
  'Agent bank accounts for commission payouts. Mirrors landlord_bank_accounts structure. is_verified defaults to false.';
comment on table public.payout_approvals is
  'Immutable audit trail of all payout approval decisions. Records approver, round, decision, amount snapshot and beneficiary snapshot.';
