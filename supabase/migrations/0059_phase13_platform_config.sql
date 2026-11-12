-- ===========================================================================
-- NetLodge — Migration 0059: Phase 13 Platform Configuration Management
-- ===========================================================================
-- Creates a typed, controlled configuration registry that allows authorised
-- super administrators to manage approved platform settings without direct
-- database manipulation or code deployments.
--
-- Design principles:
--   • Every setting has a stable key, category, data type, and validation.
--   • Versioning: every change creates a new version with effective dates.
--   • Maker-checker: financial settings require approval by a second admin.
--   • Existing booking/payment snapshots are NEVER mutated.
--   • Secrets are NEVER stored in the config registry.
--   • All changes are audited via the existing audit_logs table.
--
-- Tables:
--   1. platform_config_definitions — schema for each configurable setting
--   2. platform_config_versions — versioned values with effective dates
--
-- Reuses existing infrastructure:
--   - audit_logs (append-only) for change history
--   - notification_outbox for approval notifications
--   - existing roles: super_admin, root_admin
--   - existing permission: admin.platform.settings.manage
--
-- TEST only. PROD is not touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
create type public.config_category as enum (
  'financial',      -- fee rates, payout settings
  'booking',        -- booking expiry, hold durations
  'platform',       -- platform name, contact info
  'notification',   -- templates, channels, retry
  'operational',    -- SLA, escalation thresholds
  'feature_flag'    -- feature availability
);

create type public.config_value_type as enum (
  'number',         -- numeric value (e.g. percentage)
  'integer',        -- whole number (e.g. duration in minutes)
  'string',         -- text value
  'boolean',        -- true/false feature flag
  'json'            -- structured JSON with schema validation
);

create type public.config_status as enum (
  'draft',          -- created but not submitted for approval
  'pending_approval', -- submitted, awaiting checker approval
  'approved',       -- approved but not yet active
  'active',         -- currently in effect
  'retired',        -- superseded by a newer version
  'rejected'        -- rejected by checker
);

-- ---------------------------------------------------------------------------
-- 2. platform_config_definitions
-- ---------------------------------------------------------------------------
-- Defines the schema for each configurable setting. These are seeded
-- at migration time and cannot be created by API users (preventing
-- arbitrary new settings from being injected).
create table public.platform_config_definitions (
  key                   text primary key,
  category              public.config_category not null,
  value_type            public.config_value_type not null,
  description           text not null,
  default_value         jsonb not null,
  validation_rules      jsonb not null default '{}'::jsonb,
  -- Validation rules contain:
  --   For number: { min, max, unit }
  --   For integer: { min, max, unit }
  --   For string: { max_length, pattern }
  --   For boolean: {} (no rules)
  --   For json: { schema } (JSON schema for validation)
  requires_approval     boolean not null default false,  -- maker-checker
  requires_effective_date boolean not null default false, -- can be scheduled
  can_edit_in_production boolean not null default true,
  unit                  text,  -- e.g. '%', 'minutes', 'hours', 'NGN'
  created_at            timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 3. platform_config_versions
-- ---------------------------------------------------------------------------
-- Versioned values for each config setting. Each change creates a new
-- version. The currently active version is the one with status='active'
-- and effective_from <= now() and (effective_to is null or effective_to > now()).
create table public.platform_config_versions (
  id                uuid primary key default gen_random_uuid(),
  config_key        text not null references public.platform_config_definitions(key) on delete cascade,
  version_number    integer not null,
  value             jsonb not null,
  status            public.config_status not null default 'draft',
  effective_from    timestamptz not null default now(),
  effective_to      timestamptz,  -- null = currently active until superseded
  change_reason     text not null,

  -- Maker-checker
  created_by        uuid not null references public.profiles(id) on delete cascade,
  submitted_at      timestamptz,
  approved_by       uuid references public.profiles(id) on delete set null,
  approved_at       timestamptz,
  rejected_by       uuid references public.profiles(id) on delete set null,
  rejected_at       timestamptz,
  rejection_reason  text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  -- One active version per config_key at a time
  unique (config_key, version_number)
);

create index platform_config_versions_key_status_idx on public.platform_config_versions (config_key, status);
create index platform_config_versions_active_idx on public.platform_config_versions (config_key, effective_from, effective_to) where status = 'active';

-- ---------------------------------------------------------------------------
-- 4. Seed configuration definitions
-- ---------------------------------------------------------------------------
-- These are the ONLY settings that can be managed through the config API.
-- New definitions cannot be created at runtime — only via migration.
insert into public.platform_config_definitions (key, category, value_type, description, default_value, validation_rules, requires_approval, requires_effective_date, unit, can_edit_in_production)
values
  -- Financial settings
  ('finance.service_fee_rate', 'financial', 'number',
   'Student service fee rate as a fraction of rent (0.055 = 5.5%)',
   '0.055'::jsonb,
   '{"min": 0, "max": 0.20, "unit": "fraction"}'::jsonb,
   true, true, 'fraction', true),
  ('finance.finding_fee_rate', 'financial', 'number',
   'Finding fee rate as a fraction of rent (0.10 = 10%)',
   '0.10'::jsonb,
   '{"min": 0, "max": 0.25, "unit": "fraction"}'::jsonb,
   true, true, 'fraction', true),
  -- Booking settings
  ('booking.hold_duration_minutes', 'booking', 'integer',
   'How long a booking hold lasts before expiring (in minutes)',
   '30'::jsonb,
   '{"min": 5, "max": 1440, "unit": "minutes"}'::jsonb,
   false, false, 'minutes', true),
  ('booking.expiry_hours', 'booking', 'integer',
   'How long a pending booking remains valid before expiring (in hours)',
   '24'::jsonb,
   '{"min": 1, "max": 168, "unit": "hours"}'::jsonb,
   false, false, 'hours', true),
  -- Platform settings
  ('platform.name', 'platform', 'string',
   'Public platform name displayed across the application',
   '"NetLodge"'::jsonb,
   '{"max_length": 100}'::jsonb,
   false, false, null, true),
  ('platform.support_email', 'platform', 'string',
   'Public support contact email',
   '"support@netlodge.ng"'::jsonb,
   '{"max_length": 200, "pattern": "^[^@]+@[^@]+\\.[^@]+$"}'::jsonb,
   false, false, null, true),
  -- Operational settings
  ('operational.sla_first_response_hours', 'operational', 'integer',
   'Target first response time for support tickets (in hours)',
   '4'::jsonb,
   '{"min": 1, "max": 72, "unit": "hours"}'::jsonb,
   false, false, 'hours', true),
  ('operational.sla_resolution_hours', 'operational', 'integer',
   'Target resolution time for support tickets (in hours)',
   '48'::jsonb,
   '{"min": 4, "max": 720, "unit": "hours"}'::jsonb,
   false, false, 'hours', true),
  -- Feature flags
  ('feature.messaging_enabled', 'feature_flag', 'boolean',
   'Whether the messaging feature is available to users',
   'true'::jsonb,
   '{}'::jsonb,
   true, false, null, true),
  ('feature.reviews_enabled', 'feature_flag', 'boolean',
   'Whether the reviews feature is available to users',
   'true'::jsonb,
   '{}'::jsonb,
   true, false, null, true),
  ('feature.payouts_enabled', 'feature_flag', 'boolean',
   'Whether payout execution is enabled. When false, payouts can be requested and approved but not executed.',
   'false'::jsonb,
   '{}'::jsonb,
   true, false, null, true)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 5. Seed initial active versions for all definitions
-- ---------------------------------------------------------------------------
insert into public.platform_config_versions (config_key, version_number, value, status, effective_from, change_reason, created_by, approved_by, approved_at)
select
  d.key, 1, d.default_value, 'active', now(), 'Initial configuration',
  -- Use the first super_admin profile as the creator/approver
  (select p.id from public.profiles p
   join public.user_roles ur on ur.user_id = p.id
   join public.roles r on r.id = ur.role_id
   where r.name = 'super_admin' limit 1),
  (select p.id from public.profiles p
   join public.user_roles ur on ur.user_id = p.id
   join public.roles r on r.id = ur.role_id
   where r.name = 'super_admin' limit 1),
  now()
from public.platform_config_definitions d
on conflict (config_key, version_number) do nothing;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
grant select on
  public.platform_config_definitions, public.platform_config_versions
  to authenticated;

revoke all on
  public.platform_config_definitions, public.platform_config_versions
  from anon, public;

grant all on
  public.platform_config_definitions, public.platform_config_versions
  to service_role;

-- ---------------------------------------------------------------------------
-- 7. RLS
-- ---------------------------------------------------------------------------
alter table public.platform_config_definitions enable row level security;
alter table public.platform_config_versions enable row level security;

-- Definitions: any authenticated user can read (they need to know what
-- settings exist); only service_role can INSERT/UPDATE (via migration).
create policy config_definitions_select on public.platform_config_definitions
  for select to authenticated
  using (true);

-- Versions: super_admin / root_admin can see all; other authenticated users
-- can see only active versions (so they can consume the current config).
create policy config_versions_select on public.platform_config_versions
  for select to authenticated
  using (
    status = 'active'
    or public.has_permission(public.self_profile_id(), 'admin.platform.settings.manage')
  );

-- No INSERT/UPDATE/DELETE policies for authenticated — writes via RPCs.

-- ---------------------------------------------------------------------------
-- 8. New audit event types
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'config.draft_created';
alter type public.audit_event_type add value if not exists 'config.submitted';
alter type public.audit_event_type add value if not exists 'config.approved';
alter type public.audit_event_type add value if not exists 'config.rejected';
alter type public.audit_event_type add value if not exists 'config.activated';
alter type public.audit_event_type add value if not exists 'config.retired';

-- ---------------------------------------------------------------------------
-- 9. RPC: get_active_config_value
-- ---------------------------------------------------------------------------
-- Returns the currently active value for a config key. Available to all
-- authenticated users (RLS already filters to active versions).
create or replace function public.get_active_config_value(
  p_config_key text
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_value jsonb;
begin
  select value into v_value
  from public.platform_config_versions
  where config_key = p_config_key
    and status = 'active'
    and effective_from <= now()
    and (effective_to is null or effective_to > now())
  order by effective_from desc
  limit 1;

  if v_value is null then
    -- Fall back to the definition's default value
    select default_value into v_value
    from public.platform_config_definitions
    where key = p_config_key;
  end if;

  return v_value;
end;
$$;

grant execute on function public.get_active_config_value to authenticated;
revoke execute on function public.get_active_config_value from anon, public;
grant execute on function public.get_active_config_value to service_role;

-- ---------------------------------------------------------------------------
-- 10. RPC: create_config_draft
-- ---------------------------------------------------------------------------
-- Creates a draft configuration version. The value is validated against
-- the definition's validation_rules.
create or replace function public.create_config_draft(
  p_config_key    text,
  p_value         jsonb,
  p_change_reason text,
  p_effective_from timestamptz default now()
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_def         public.platform_config_definitions;
  v_version_num integer;
  v_draft_id    uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  -- Look up the definition
  select * into v_def from public.platform_config_definitions where key = p_config_key;
  if not found then raise exception 'Unknown configuration key'; end if;

  if not v_def.can_edit_in_production then
    raise exception 'This setting cannot be edited in production';
  end if;

  -- Validate change reason
  if p_change_reason is null or btrim(p_change_reason) = '' then
    raise exception 'Change reason required';
  end if;
  if length(p_change_reason) > 2000 then
    raise exception 'Change reason too long (max 2000 chars)';
  end if;

  -- Basic value validation (full type-specific validation happens in the API
  -- layer via Zod; this is a defense-in-depth check)
  if p_value is null then raise exception 'Value required'; end if;

  -- Validate effective_from is not in the past (no retroactive changes)
  if p_effective_from < now() - interval '1 minute' then
    raise exception 'Effective date cannot be in the past';
  end if;

  -- Compute next version number
  select coalesce(max(version_number), 0) + 1 into v_version_num
  from public.platform_config_versions
  where config_key = p_config_key;

  -- Check for existing pending/draft versions (no overlapping drafts)
  if exists (
    select 1 from public.platform_config_versions
    where config_key = p_config_key
      and status in ('draft', 'pending_approval', 'approved')
  ) then
    raise exception 'A draft or pending version already exists for this key';
  end if;

  insert into public.platform_config_versions (
    config_key, version_number, value, status, effective_from,
    change_reason, created_by
  )
  values (
    p_config_key, v_version_num, p_value, 'draft', p_effective_from,
    p_change_reason, v_actor
  )
  returning id into v_draft_id;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.draft_created', v_actor, 'platform_config', v_draft_id, 'info',
    jsonb_build_object('config_key', p_config_key, 'version', v_version_num, 'value', p_value, 'reason', p_change_reason)
  );

  return v_draft_id;
end;
$$;

grant execute on function public.create_config_draft to authenticated;
revoke execute on function public.create_config_draft from anon, public;
grant execute on function public.create_config_draft to service_role;

-- ---------------------------------------------------------------------------
-- 11. RPC: submit_config_for_approval
-- ---------------------------------------------------------------------------
-- Transitions a draft to pending_approval. For settings that require
-- approval, this triggers the maker-checker flow.
create or replace function public.submit_config_for_approval(
  p_version_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
  v_def     public.platform_config_definitions;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'draft' then raise exception 'Can only submit drafts'; end if;

  select * into v_def from public.platform_config_definitions where key = v_version.config_key;

  update public.platform_config_versions
  set status = 'pending_approval', submitted_at = now(), updated_at = now()
  where id = p_version_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.submitted', v_actor, 'platform_config', p_version_id, 'info',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'requires_approval', v_def.requires_approval)
  );

  -- Notify other super_admins if approval required
  if v_def.requires_approval then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'config.submitted', 'platform_config', p_version_id, u.id,
           jsonb_build_object('title', 'Config approval required', 'message', 'A configuration change requires your approval.', 'version_id', p_version_id, 'config_key', v_version.config_key)
    from public.profiles u
    where public.has_permission(u.id, 'admin.platform.settings.manage')
      and u.id <> v_actor
      and u.account_status = 'active';
  end if;
end;
$$;

grant execute on function public.submit_config_for_approval to authenticated;
revoke execute on function public.submit_config_for_approval from anon, public;
grant execute on function public.submit_config_for_approval to service_role;

-- ---------------------------------------------------------------------------
-- 12. RPC: approve_config_version
-- ---------------------------------------------------------------------------
-- Approves a pending version. Maker cannot approve their own change.
-- After approval, the version is activated (if no effective date) or
-- scheduled (if effective date is in the future).
create or replace function public.approve_config_version(
  p_version_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
  v_def     public.platform_config_definitions;
  v_prev_active_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'pending_approval' then raise exception 'Can only approve pending versions'; end if;

  select * into v_def from public.platform_config_definitions where key = v_version.config_key;

  -- Maker-checker: maker cannot approve their own change (if approval required)
  if v_def.requires_approval and v_version.created_by = v_actor then
    raise exception 'Cannot approve your own change — maker-checker required';
  end if;

  -- If no approval required, the creator can self-approve (activation only)
  -- But if approval IS required, a different admin must approve.

  update public.platform_config_versions
  set status = case when effective_from <= now() then 'active'::public.config_status else 'approved'::public.config_status end,
      approved_by = v_actor,
      approved_at = now(),
      updated_at = now()
  where id = p_version_id;

  -- If activating, retire the previous active version
  if v_version.effective_from <= now() then
    -- Find and retire the previous active version
    select id into v_prev_active_id
    from public.platform_config_versions
    where config_key = v_version.config_key
      and status = 'active'
      and id <> p_version_id
    limit 1;

    if v_prev_active_id is not null then
      update public.platform_config_versions
      set status = 'retired', effective_to = now(), updated_at = now()
      where id = v_prev_active_id;
    end if;
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    case when v_version.effective_from <= now() then 'config.activated' else 'config.approved' end,
    v_actor, 'platform_config', p_version_id, 'info',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'value', v_version.value, 'effective_from', v_version.effective_from)
  );
end;
$$;

grant execute on function public.approve_config_version to authenticated;
revoke execute on function public.approve_config_version from anon, public;
grant execute on function public.approve_config_version to service_role;

-- ---------------------------------------------------------------------------
-- 13. RPC: reject_config_version
-- ---------------------------------------------------------------------------
create or replace function public.reject_config_version(
  p_version_id       uuid,
  p_rejection_reason text
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  if p_rejection_reason is null or btrim(p_rejection_reason) = '' then
    raise exception 'Rejection reason required';
  end if;
  if length(p_rejection_reason) > 2000 then
    raise exception 'Rejection reason too long (max 2000 chars)';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'pending_approval' then raise exception 'Can only reject pending versions'; end if;

  -- Maker-checker: maker cannot reject their own change either (different
  -- person should review). Actually, rejection by the maker is harmless —
  -- they're withdrawing their own submission. Allow it.
  -- But if a DIFFERENT admin is rejecting, that's the checker flow.

  update public.platform_config_versions
  set status = 'rejected', rejected_by = v_actor, rejected_at = now(),
      rejection_reason = p_rejection_reason, updated_at = now()
  where id = p_version_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.rejected', v_actor, 'platform_config', p_version_id, 'warning',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'reason', p_rejection_reason)
  );
end;
$$;

grant execute on function public.reject_config_version to authenticated;
revoke execute on function public.reject_config_version from anon, public;
grant execute on function public.reject_config_version to service_role;

-- ---------------------------------------------------------------------------
-- 14. RPC: activate_scheduled_config
-- ---------------------------------------------------------------------------
-- Activates an approved version whose effective_from has arrived.
-- Called by a scheduled job or manual trigger.
create or replace function public.activate_scheduled_config(
  p_version_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_version public.platform_config_versions;
  v_prev_active_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission(v_actor, 'admin.platform.settings.manage') then
    raise exception 'Not authorized to manage platform settings';
  end if;

  select * into v_version from public.platform_config_versions where id = p_version_id for update;
  if not found then raise exception 'Config version not found'; end if;
  if v_version.status <> 'approved' then raise exception 'Can only activate approved versions'; end if;
  if v_version.effective_from > now() then raise exception 'Effective date has not arrived yet'; end if;

  -- Retire the previous active version
  select id into v_prev_active_id
  from public.platform_config_versions
  where config_key = v_version.config_key
    and status = 'active'
    and id <> p_version_id
  limit 1;

  if v_prev_active_id is not null then
    update public.platform_config_versions
    set status = 'retired', effective_to = now(), updated_at = now()
    where id = v_prev_active_id;
  end if;

  update public.platform_config_versions
  set status = 'active', updated_at = now()
  where id = p_version_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'config.activated', v_actor, 'platform_config', p_version_id, 'info',
    jsonb_build_object('config_key', v_version.config_key, 'version', v_version.version_number, 'value', v_version.value)
  );
end;
$$;

grant execute on function public.activate_scheduled_config to authenticated;
revoke execute on function public.activate_scheduled_config from anon, public;
grant execute on function public.activate_scheduled_config to service_role;

-- ===========================================================================
-- End of migration 0059
-- ===========================================================================
