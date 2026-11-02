-- ===========================================================================
-- NetLodge Schema Migration — Part 37: Platform Settings Changes (Reauth + Dual Approval)
-- ===========================================================================
-- Implements the audited, reauthenticated workflow for platform settings
-- mutations documented in NETLODGE_PRODUCT_REQUIREMENTS_DOCUMENT.md
-- Section 22 (Financial Integrity Requirements F25 + F26).
--
-- This migration:
--   1. Creates platform_settings_changes table to track pending/approved/
--      rejected change requests.
--   2. Creates submit_setting_change() RPC — records a pending change.
--      Reauthentication (current password verification) happens at the
--      API layer using Supabase Auth's signInWithPassword — the RPC
--      itself just records the change after the API layer has verified
--      the caller's identity.
--   3. Creates approve_setting_change() RPC — applies a pending change
--      to platform_settings. Requires a DIFFERENT super_admin than the
--      submitter (dual approval for high-impact changes).
--   4. Creates reject_setting_change() RPC — rejects a pending change
--      with a reason.
--   5. RLS policies: super_admin read all; super_admin insert; super_admin
--      update status (approve/reject).
--
-- High-impact settings (commission rate, refund window, settlement cadence)
-- require DUAL APPROVAL — submitter ≠ approver.
-- Lower-impact settings (e.g., verification SLA hours) can be applied
-- directly by a single super_admin (still reauthenticated).
--
-- Related user stories:
--   NL-O-CONFIG-001 — Configure platform settings
--
-- Closes gap GA-ADMIN-001 from NETLODGE_IMPLEMENTATION_GAP_ANALYSIS.md.
-- ===========================================================================

-- ===========================================================================
-- 1. platform_settings_changes table
-- ===========================================================================

do $$ begin
  create type setting_change_status as enum ('pending', 'approved', 'rejected', 'applied', 'failed');
exception when duplicate_object then null; end $$;

create table if not exists public.platform_settings_changes (
  id uuid primary key default uuid_generate_v4(),
  setting_key text not null references public.platform_settings(key) on delete restrict,
  old_value text not null,
  new_value text not null,
  reason text not null,
  status setting_change_status not null default 'pending',
  submitted_by uuid not null references public.profiles(id) on delete restrict,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_notes text,
  applied_at timestamptz,
  requires_dual_approval boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_settings_changes_status
  on public.platform_settings_changes(status, submitted_at desc);

create index if not exists idx_settings_changes_submitted_by
  on public.platform_settings_changes(submitted_by);

create index if not exists idx_settings_changes_setting_key
  on public.platform_settings_changes(setting_key);

drop trigger if exists platform_settings_changes_updated_at on public.platform_settings_changes;
create trigger platform_settings_changes_updated_at
  before update on public.platform_settings_changes
  for each row execute function public.handle_updated_at();

-- Make sure we track who changed what (immutable audit log entries are
-- added by the RPCs).

-- ===========================================================================
-- 2. submit_setting_change() RPC
-- ===========================================================================

create or replace function public.submit_setting_change(
  p_setting_key text,
  p_new_value text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_existing public.platform_settings;
  v_change_id uuid;
  v_is_high_impact boolean;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Authorization: super_admin only
  select array_agg(role) into v_user_roles
  from public.user_roles
  where user_id = v_user;

  if not v_user_roles ? 'super_admin' then
    raise exception 'Not authorized: requires super_admin role' using errcode = '42501';
  end if;

  -- Load existing setting
  select * into v_existing
  from public.platform_settings
  where key = p_setting_key
  for update;

  if not found then
    raise exception 'Setting not found: %', p_setting_key using errcode = 'P0002';
  end if;

  -- Validate reason
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required for setting changes' using errcode = '23502';
  end if;

  -- Determine if dual approval is required (high-impact categories)
  v_is_high_impact := v_existing.category in ('commission', 'payments', 'security')
    or v_existing.requires_reauth = true;

  -- Insert the change request
  insert into public.platform_settings_changes (
    setting_key, old_value, new_value, reason, status,
    submitted_by, requires_dual_approval
  ) values (
    p_setting_key, v_existing.value, p_new_value, p_reason,
    'pending'::public.setting_change_status, v_user, v_is_high_impact
  )
  returning id into v_change_id;

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'setting_change_submitted',
    'platform_setting',
    p_setting_key,
    jsonb_build_object('value', v_existing.value),
    jsonb_build_object('value', p_new_value, 'change_id', v_change_id, 'requires_dual_approval', v_is_high_impact),
    p_reason
  );

  return v_change_id;
end;
$$;

revoke execute on function public.submit_setting_change(text, text, text) from anon;

-- ===========================================================================
-- 3. approve_setting_change() RPC
-- ===========================================================================

create or replace function public.approve_setting_change(
  p_change_id uuid,
  p_review_notes text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_change public.platform_settings_changes;
  v_setting public.platform_settings;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select array_agg(role) into v_user_roles
  from public.user_roles
  where user_id = v_user;

  if not v_user_roles ? 'super_admin' then
    raise exception 'Not authorized: requires super_admin role' using errcode = '42501';
  end if;

  -- Load change (FOR UPDATE to serialize concurrent approvals)
  select * into v_change
  from public.platform_settings_changes
  where id = p_change_id
  for update;

  if not found then
    raise exception 'Change request not found' using errcode = 'P0002';
  end if;

  -- Validate status
  if v_change.status <> 'pending' then
    raise exception 'Change request is not pending (current status: %)', v_change.status
      using errcode = 'P0003';
  end if;

  -- Dual approval check: high-impact changes cannot be self-approved
  if v_change.requires_dual_approval = true and v_change.submitted_by = v_user then
    raise exception 'High-impact setting changes require approval from a DIFFERENT super_admin. You submitted this change, so you cannot approve it.'
      using errcode = '42501';
  end if;

  -- Apply the change to platform_settings
  update public.platform_settings
    set value = v_change.new_value,
        updated_at = now(),
        updated_by = v_user
    where key = v_change.setting_key;

  if not found then
    -- Setting was deleted between submit and approve — mark as failed
    update public.platform_settings_changes
      set status = 'failed'::public.setting_change_status,
          reviewed_by = v_user,
          reviewed_at = now(),
          review_notes = coalesce(p_review_notes, 'Setting no longer exists')
      where id = p_change_id;
    return 'failed';
  end if;

  -- Mark as approved + applied
  update public.platform_settings_changes
    set status = 'applied'::public.setting_change_status,
        reviewed_by = v_user,
        reviewed_at = now(),
        review_notes = p_review_notes,
        applied_at = now()
    where id = p_change_id;

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'setting_change_applied',
    'platform_setting',
    v_change.setting_key,
    jsonb_build_object('value', v_change.old_value, 'change_id', p_change_id),
    jsonb_build_object('value', v_change.new_value, 'change_id', p_change_id, 'submitted_by', v_change.submitted_by),
    coalesce(p_review_notes, v_change.reason)
  );

  return 'applied';
end;
$$;

revoke execute on function public.approve_setting_change(uuid, text) from anon;

-- ===========================================================================
-- 4. reject_setting_change() RPC
-- ===========================================================================

create or replace function public.reject_setting_change(
  p_change_id uuid,
  p_review_notes text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_change public.platform_settings_changes;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select array_agg(role) into v_user_roles
  from public.user_roles
  where user_id = v_user;

  if not v_user_roles ? 'super_admin' then
    raise exception 'Not authorized: requires super_admin role' using errcode = '42501';
  end if;

  if p_review_notes is null or btrim(p_review_notes) = '' then
    raise exception 'Rejection reason is required' using errcode = '23502';
  end if;

  select * into v_change
  from public.platform_settings_changes
  where id = p_change_id
  for update;

  if not found then
    raise exception 'Change request not found' using errcode = 'P0002';
  end if;

  if v_change.status <> 'pending' then
    raise exception 'Change request is not pending (current status: %)', v_change.status
      using errcode = 'P0003';
  end if;

  -- Dual approval check: rejecter must differ from submitter for high-impact
  if v_change.requires_dual_approval = true and v_change.submitted_by = v_user then
    raise exception 'High-impact setting changes require review from a DIFFERENT super_admin.'
      using errcode = '42501';
  end if;

  update public.platform_settings_changes
    set status = 'rejected'::public.setting_change_status,
        reviewed_by = v_user,
        reviewed_at = now(),
        review_notes = p_review_notes
    where id = p_change_id;

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'setting_change_rejected',
    'platform_setting',
    v_change.setting_key,
    jsonb_build_object('change_id', p_change_id, 'submitted_by', v_change.submitted_by),
    jsonb_build_object('change_id', p_change_id, 'status', 'rejected'),
    p_review_notes
  );

  return 'rejected';
end;
$$;

revoke execute on function public.reject_setting_change(uuid, text) from anon;

-- ===========================================================================
-- 5. RLS policies for platform_settings_changes
-- ===========================================================================

alter table public.platform_settings_changes enable row level security;

drop policy if exists "Settings changes: super_admin read all" on public.platform_settings_changes;
create policy "Settings changes: super_admin read all"
  on public.platform_settings_changes for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role = 'super_admin'
    )
  );

drop policy if exists "Settings changes: super_admin insert" on public.platform_settings_changes;
create policy "Settings changes: super_admin insert"
  on public.platform_settings_changes for insert to authenticated
  with check (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role = 'super_admin'
    )
  );

drop policy if exists "Settings changes: super_admin update" on public.platform_settings_changes;
create policy "Settings changes: super_admin update"
  on public.platform_settings_changes for update to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role = 'super_admin'
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role = 'super_admin'
    )
  );

-- ===========================================================================
-- 6. Comments
-- ===========================================================================

comment on table public.platform_settings_changes is
  'Pending and historical platform setting change requests. High-impact categories (commission, payments, security, requires_reauth=true) require dual approval: submitter ≠ approver.';
comment on function public.submit_setting_change(text, text, text) is
  'Submit a pending platform setting change. super_admin only. Reauthentication verified at API layer.';
comment on function public.approve_setting_change(uuid, text) is
  'Approve and apply a pending setting change. super_admin only. For high-impact changes, approver must differ from submitter.';
comment on function public.reject_setting_change(uuid, text) is
  'Reject a pending setting change with a reason. super_admin only.';
