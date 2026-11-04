-- ===========================================================================
-- NetLodge Schema Migration — Part 40: DSAR Workflow
-- ===========================================================================
-- Implements the Data Subject Access Request workflow required by NDPA
-- Section 35 (right of access) and Section 36 (right to rectification).
--
-- A DSAR allows a user to request:
--   - access: view all data NetLodge holds about them
--   - export: download a ZIP of all their data (machine-readable)
--   - rectification: correct inaccurate data
--   - erasure: delete their data (redirects to account_deletion_requests)
--   - objection: object to specific processing
--
-- NDPA requires platforms to fulfil DSARs within 30 days.
--
-- This migration:
--   1. Creates dsar_requests table
--   2. Creates submit_dsar() RPC (users submit requests)
--   3. Creates fulfill_dsar() RPC (super_admin marks request fulfilled)
--   4. Creates reject_dsar() RPC (super_admin rejects with reason)
--   5. RLS: users read own; admins read all; admins update
--
-- Related: NL-R-NDPA-002 (Implement DSAR workflow)
-- ===========================================================================

-- ===========================================================================
-- 1. dsar_requests table
-- ===========================================================================

do $$ begin
  create type dsar_request_type as enum (
    'access', 'export', 'rectification', 'erasure', 'objection'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type dsar_status as enum (
    'pending', 'processing', 'fulfilled', 'rejected', 'cancelled'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.dsar_requests (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  request_type dsar_request_type not null,
  description text not null,
  status dsar_status not null default 'pending',
  submitted_at timestamptz not null default now(),
  sla_deadline timestamptz not null default (now() + interval '30 days'),
  processing_started_at timestamptz,
  fulfilled_at timestamptz,
  fulfilled_by uuid references public.profiles(id) on delete set null,
  export_storage_path text,
  rejection_reason text,
  fulfillment_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_dsar_status on public.dsar_requests(status, submitted_at desc);
create index if not exists idx_dsar_user on public.dsar_requests(user_id, submitted_at desc);
create index if not exists idx_dsar_sla on public.dsar_requests(sla_deadline) where status in ('pending', 'processing');

drop trigger if exists dsar_requests_updated_at on public.dsar_requests;
create trigger dsar_requests_updated_at
  before update on public.dsar_requests
  for each row execute function public.handle_updated_at();

-- ===========================================================================
-- 2. submit_dsar() RPC
-- ===========================================================================

create or replace function public.submit_dsar(
  p_request_type dsar_request_type,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_description is null or btrim(p_description) = '' then
    raise exception 'Description is required' using errcode = '23502';
  end if;

  if length(p_description) > 2000 then
    raise exception 'Description must be under 2000 characters' using errcode = '22001';
  end if;

  -- For erasure requests, redirect to the account deletion flow
  -- (which has a 14-day cooling-off period and active booking checks)
  if p_request_type = 'erasure' then
    raise exception
      'Erasure requests are handled via the account deletion flow. Use /api/account/delete-request instead.'
      using errcode = 'P0003';
  end if;

  insert into public.dsar_requests (
    user_id, request_type, description, status, submitted_at, sla_deadline
  ) values (
    v_user, p_request_type, p_description, 'pending'::public.dsar_status,
    now(), now() + interval '30 days'
  )
  returning id into v_id;

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, after_state, reason
  ) values (
    v_user,
    'dsar_submitted',
    'dsar_request',
    v_id::text,
    jsonb_build_object('request_type', p_request_type, 'sla_deadline', now() + interval '30 days'),
    p_description
  );

  return v_id;
end;
$$;

revoke execute on function public.submit_dsar(dsar_request_type, text) from anon;

-- ===========================================================================
-- 3. start_dsar_processing() RPC — admin marks request as in progress
-- ===========================================================================

create or replace function public.start_dsar_processing(
  p_request_id uuid,
  p_notes text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_request public.dsar_requests;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select array_agg(role) into v_user_roles
  from public.user_roles where user_id = v_user;

  if not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized: requires super_admin or support_staff role'
      using errcode = '42501';
  end if;

  select * into v_request from public.dsar_requests where id = p_request_id for update;
  if not found then
    raise exception 'DSAR request not found' using errcode = 'P0002';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'DSAR is not pending (current: %)', v_request.status using errcode = 'P0003';
  end if;

  update public.dsar_requests
    set status = 'processing'::public.dsar_status,
        processing_started_at = now(),
        fulfillment_notes = p_notes
    where id = p_request_id;

  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user, 'dsar_processing_started', 'dsar_request', p_request_id::text,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'processing', 'started_at', now()),
    coalesce(p_notes, 'Admin started processing')
  );

  return 'processing';
end;
$$;

revoke execute on function public.start_dsar_processing(uuid, text) from anon;

-- ===========================================================================
-- 4. fulfill_dsar() RPC — admin marks request fulfilled with export path
-- ===========================================================================

create or replace function public.fulfill_dsar(
  p_request_id uuid,
  p_export_storage_path text default null,
  p_notes text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_request public.dsar_requests;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select array_agg(role) into v_user_roles
  from public.user_roles where user_id = v_user;

  if not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized: requires super_admin or support_staff role'
      using errcode = '42501';
  end if;

  select * into v_request from public.dsar_requests where id = p_request_id for update;
  if not found then
    raise exception 'DSAR request not found' using errcode = 'P0002';
  end if;

  if v_request.status not in ('pending', 'processing') then
    raise exception 'DSAR cannot be fulfilled from status: %', v_request.status
      using errcode = 'P0003';
  end if;

  update public.dsar_requests
    set status = 'fulfilled'::public.dsar_status,
        fulfilled_at = now(),
        fulfilled_by = v_user,
        export_storage_path = coalesce(p_export_storage_path, export_storage_path),
        fulfillment_notes = p_notes
    where id = p_request_id;

  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user, 'dsar_fulfilled', 'dsar_request', p_request_id::text,
    jsonb_build_object('status', v_request.status),
    jsonb_build_object('status', 'fulfilled', 'fulfilled_at', now(), 'fulfilled_by', v_user),
    coalesce(p_notes, 'DSAR fulfilled')
  );

  return 'fulfilled';
end;
$$;

revoke execute on function public.fulfill_dsar(uuid, text, text) from anon;

-- ===========================================================================
-- 5. reject_dsar() RPC
-- ===========================================================================

create or replace function public.reject_dsar(
  p_request_id uuid,
  p_rejection_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_request public.dsar_requests;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select array_agg(role) into v_user_roles
  from public.user_roles where user_id = v_user;

  if not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized: requires super_admin or support_staff role'
      using errcode = '42501';
  end if;

  if p_rejection_reason is null or btrim(p_rejection_reason) = '' then
    raise exception 'Rejection reason is required' using errcode = '23502';
  end if;

  select * into v_request from public.dsar_requests where id = p_request_id for update;
  if not found then
    raise exception 'DSAR request not found' using errcode = 'P0002';
  end if;

  if v_request.status not in ('pending', 'processing') then
    raise exception 'DSAR cannot be rejected from status: %', v_request.status
      using errcode = 'P0003';
  end if;

  update public.dsar_requests
    set status = 'rejected'::public.dsar_status,
        fulfilled_at = now(),
        fulfilled_by = v_user,
        rejection_reason = p_rejection_reason
    where id = p_request_id;

  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user, 'dsar_rejected', 'dsar_request', p_request_id::text,
    jsonb_build_object('status', v_request.status),
    jsonb_build_object('status', 'rejected', 'rejected_at', now()),
    p_rejection_reason
  );

  return 'rejected';
end;
$$;

revoke execute on function public.reject_dsar(uuid, text) from anon;

-- ===========================================================================
-- 6. RLS policies
-- ===========================================================================

alter table public.dsar_requests enable row level security;

drop policy if exists "DSAR: users read own" on public.dsar_requests;
create policy "DSAR: users read own"
  on public.dsar_requests for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "DSAR: users insert own" on public.dsar_requests;
create policy "DSAR: users insert own"
  on public.dsar_requests for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "DSAR: admins read all" on public.dsar_requests;
create policy "DSAR: admins read all"
  on public.dsar_requests for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'support_staff')
    )
  );

drop policy if exists "DSAR: admins update" on public.dsar_requests;
create policy "DSAR: admins update"
  on public.dsar_requests for update to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'support_staff')
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'support_staff')
    )
  );

-- ===========================================================================
-- 7. Comments
-- ===========================================================================

comment on table public.dsar_requests is
  'NDPA Data Subject Access Requests. 30-day SLA enforced via sla_deadline column.';
comment on function public.submit_dsar(dsar_request_type, text) is
  'Submit a DSAR. Erasure requests redirect to account deletion flow (cooling-off period).';
comment on function public.fulfill_dsar(uuid, text, text) is
  'Mark DSAR as fulfilled. super_admin or support_staff only. Records export path + notes.';
