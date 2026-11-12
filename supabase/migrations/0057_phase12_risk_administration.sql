-- ===========================================================================
-- NetLodge — Migration 0057: Phase 12 Risk Administration domain
-- ===========================================================================
-- Creates the risk flag lifecycle for financial and operational risk:
--   1. risk_flags — main risk case table
--   2. risk_notes — investigation notes (public + internal visibility)
--   3. risk_status_history — status transitions (append-only)
--
-- Reuses existing infrastructure:
--   - notification_outbox for event delivery
--   - audit_logs (append-only) for operational audit
--   - existing roles: risk_admin, finance_admin, super_admin
--   - existing authorization helpers: self_profile_id, has_permission,
--     is_account_active
--
-- New permissions:
--   risk.flags.read         — read risk flags
--   risk.flags.investigate  — investigate, add notes, change status
--   risk.flags.resolve      — resolve or dismiss flags
--   risk.flags.manage_all   — supervisor: all queues, metrics
--
-- New audit event types:
--   risk.flag.created, .investigated, .escalated, .resolved, .dismissed
--
-- Design constraints:
--   • Never edits an applied migration.
--   • All new RPCs are SECURITY DEFINER with set search_path = public, auth.
--   • Risk flags never automatically freeze accounts, reverse payments,
--     reject payouts, or change bookings. They are observational +
--     investigative only. Any punitive action requires a separate
--     authorised workflow.
--   • No broad authenticated DML — writes via RPCs only.
--
-- TEST only. PROD is not touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
create type public.risk_flag_status as enum (
  'open',              -- created, awaiting investigation
  'investigating',     -- assigned and under investigation
  'escalated',         -- escalated to supervisor
  'resolved',          -- resolved (issue confirmed + addressed)
  'dismissed'          -- dismissed (false positive or no action needed)
);

create type public.risk_flag_category as enum (
  'payment_failure',        -- repeated failed payment attempts
  'duplicate_payment',      -- multiple payment refs for one booking
  'amount_mismatch',        -- payment amount ≠ expected amount
  'booking_anomaly',        -- repeated cancellations or unusual patterns
  'payout_anomaly',         -- suspicious payout request patterns
  'verification_failure',   -- repeated identity verification failures
  'reconciliation_anomaly', -- reconciliation exceptions
  'support_complaint',      -- repeated transaction-related complaints
  'unusual_activity',       -- general unusual account activity
  'other'                   -- manual flag with description
);

create type public.risk_severity as enum (
  'low',      -- informational, monitor
  'medium',   -- needs investigation
  'high',     -- likely issue, prompt action
  'critical'  -- severe, immediate attention
);

create type public.risk_note_visibility as enum (
  'public',          -- visible to all risk investigators + supervisors
  'internal'         -- supervisor-only (never visible to investigators)
);

-- ---------------------------------------------------------------------------
-- 2. risk_flags
-- ---------------------------------------------------------------------------
create table public.risk_flags (
  id              uuid primary key default gen_random_uuid(),
  reference       text not null unique,  -- NL-RISK-000001
  category        public.risk_flag_category not null,
  severity        public.risk_severity not null default 'medium',
  status          public.risk_flag_status not null default 'open',
  title           text not null,
  description     text not null,

  -- The subject of the risk flag (what is being flagged)
  subject_type    text not null check (subject_type in ('booking','payment','payout','user','property','support_ticket')),
  subject_id      uuid,  -- the id of the subject record (nullable for general flags)

  -- Who raised the flag and when
  raised_by       uuid not null references public.profiles(id) on delete cascade,
  raised_at       timestamptz not null default now(),

  -- Investigation assignment
  assigned_to     uuid references public.profiles(id) on delete set null,

  -- Resolution record
  resolution_note text,
  resolved_by     uuid references public.profiles(id) on delete set null,
  resolved_at     timestamptz,

  -- Evidence (structured JSONB — references to related records, metrics, etc.)
  evidence        jsonb not null default '{}'::jsonb,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index risk_flags_status_idx on public.risk_flags (status);
create index risk_flags_severity_status_idx on public.risk_flags (severity, status);
create index risk_flags_category_idx on public.risk_flags (category);
create index risk_flags_assigned_idx on public.risk_flags (assigned_to) where assigned_to is not null;
create index risk_flags_subject_idx on public.risk_flags (subject_type, subject_id) where subject_id is not null;
create index risk_flags_reference_idx on public.risk_flags (reference);

-- ---------------------------------------------------------------------------
-- 3. risk_notes (investigation notes)
-- ---------------------------------------------------------------------------
create table public.risk_notes (
  id              uuid primary key default gen_random_uuid(),
  flag_id         uuid not null references public.risk_flags(id) on delete cascade,
  author_id       uuid not null references public.profiles(id) on delete cascade,
  body            text not null,
  visibility      public.risk_note_visibility not null default 'public',
  created_at      timestamptz not null default now()
);

create index risk_notes_flag_idx on public.risk_notes (flag_id, created_at asc);

-- ---------------------------------------------------------------------------
-- 4. risk_status_history (append-only transitions)
-- ---------------------------------------------------------------------------
create table public.risk_status_history (
  id          uuid primary key default gen_random_uuid(),
  flag_id     uuid not null references public.risk_flags(id) on delete cascade,
  from_status public.risk_flag_status,
  to_status   public.risk_flag_status not null,
  changed_by  uuid not null references public.profiles(id) on delete cascade,
  reason      text,
  created_at  timestamptz not null default now()
);

create index risk_status_history_flag_idx on public.risk_status_history (flag_id, created_at asc);

-- ---------------------------------------------------------------------------
-- 5. New audit event types
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'risk.flag.created';
alter type public.audit_event_type add value if not exists 'risk.flag.investigated';
alter type public.audit_event_type add value if not exists 'risk.flag.escalated';
alter type public.audit_event_type add value if not exists 'risk.flag.resolved';
alter type public.audit_event_type add value if not exists 'risk.flag.dismissed';

-- ---------------------------------------------------------------------------
-- 6. New permissions
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description, category)
values
  ('risk.flags.read',         'Read risk flags', 'risk'),
  ('risk.flags.investigate',  'Investigate risk flags, add notes, change status', 'risk'),
  ('risk.flags.resolve',      'Resolve or dismiss risk flags', 'risk'),
  ('risk.flags.manage_all',   'Supervisor: all risk queues, metrics, escalation', 'risk')
on conflict do nothing;

-- Map risk permissions to risk_admin and super_admin.
-- risk_admin gets operational permissions (read, investigate, resolve).
-- super_admin gets all including manage_all.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where
  (
    (r.name = 'risk_admin' and p.code in (
      'risk.flags.read', 'risk.flags.investigate', 'risk.flags.resolve'
    ))
    or (r.name = 'super_admin' and p.code in (
      'risk.flags.read', 'risk.flags.investigate', 'risk.flags.resolve', 'risk.flags.manage_all'
    ))
    or (r.name = 'finance_admin' and p.code in (
      'risk.flags.read', 'risk.flags.investigate'
    ))
  )
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------
grant select on
  public.risk_flags, public.risk_notes, public.risk_status_history
  to authenticated;

revoke all on
  public.risk_flags, public.risk_notes, public.risk_status_history
  from anon, public;

grant all on
  public.risk_flags, public.risk_notes, public.risk_status_history
  to service_role;

-- ---------------------------------------------------------------------------
-- 8. RLS
-- ---------------------------------------------------------------------------
alter table public.risk_flags            enable row level security;
alter table public.risk_notes             enable row level security;
alter table public.risk_status_history    enable row level security;

-- risk_flags SELECT: risk.flags.read permission holders see all;
-- assigned_to sees assigned flags.
create policy risk_flags_select on public.risk_flags
  for select to authenticated
  using (
    assigned_to = public.self_profile_id()
    or public.has_permission(public.self_profile_id(), 'risk.flags.read')
  );

-- risk_notes SELECT: investigators see public notes; supervisors see all.
-- Internal notes are supervisor-only (risk.flags.manage_all).
create policy risk_notes_select on public.risk_notes
  for select to authenticated
  using (
    exists (
      select 1 from public.risk_flags f
      where f.id = risk_notes.flag_id
      and (
        (risk_notes.visibility = 'public'
         and (f.assigned_to = public.self_profile_id()
              or public.has_permission(public.self_profile_id(), 'risk.flags.read')))
        or (risk_notes.visibility = 'internal'
            and public.has_permission(public.self_profile_id(), 'risk.flags.manage_all'))
      )
    )
  );

-- risk_status_history SELECT: same as risk_flags
create policy risk_status_history_select on public.risk_status_history
  for select to authenticated
  using (
    exists (
      select 1 from public.risk_flags f
      where f.id = risk_status_history.flag_id
      and (
        f.assigned_to = public.self_profile_id()
        or public.has_permission(public.self_profile_id(), 'risk.flags.read')
      )
    )
  );

-- No INSERT/UPDATE/DELETE policies for authenticated — writes via RPCs.

-- ---------------------------------------------------------------------------
-- 9. RPC: create_risk_flag
-- ---------------------------------------------------------------------------
-- Creates a risk flag. Can be raised by any user with risk.flags.read
-- (risk_admin, finance_admin, super_admin) or automatically by the system.
-- The flag does NOT take any punitive action — it is observational only.
create or replace function public.create_risk_flag(
  p_category      public.risk_flag_category,
  p_severity      public.risk_severity,
  p_title         text,
  p_description   text,
  p_subject_type  text,
  p_subject_id    uuid default null,
  p_evidence      jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor      uuid;
  v_flag_id    uuid;
  v_reference  text;
  v_seq        integer;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'risk.flags.read') then
    raise exception 'Not authorized to create risk flags';
  end if;
  if p_title is null or btrim(p_title) = '' then raise exception 'Title required'; end if;
  if length(p_title) > 200 then raise exception 'Title too long (max 200 chars)'; end if;
  if p_description is null or btrim(p_description) = '' then raise exception 'Description required'; end if;
  if length(p_description) > 5000 then raise exception 'Description too long (max 5000 chars)'; end if;
  if p_subject_type not in ('booking','payment','payout','user','property','support_ticket') then
    raise exception 'Invalid subject_type';
  end if;

  -- Generate sequential reference: NL-RISK-XXXXXX
  select coalesce(max(seq), 0) + 1 into v_seq
  from (
    select substring(reference from 9)::integer as seq
    from public.risk_flags
    where reference ~ '^NL-RISK-[0-9]+$'
  ) sub;
  v_reference := 'NL-RISK-' || lpad(v_seq::text, 6, '0');

  insert into public.risk_flags (
    reference, category, severity, status, title, description,
    subject_type, subject_id, raised_by, evidence
  )
  values (
    v_reference, p_category, p_severity, 'open', p_title, p_description,
    p_subject_type, p_subject_id, v_actor, p_evidence
  )
  returning id into v_flag_id;

  -- Status history: initial 'open'
  insert into public.risk_status_history (flag_id, from_status, to_status, changed_by, reason)
  values (v_flag_id, null, 'open'::public.risk_flag_status, v_actor, 'Flag created');

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'risk.flag.created', v_actor, 'risk_flag', v_flag_id,
    case p_severity::text when 'critical' then 'critical' when 'high' then 'warning' else 'info' end,
    jsonb_build_object('reference', v_reference, 'category', p_category::text, 'severity', p_severity::text, 'subject_type', p_subject_type)
  );

  -- Notify risk supervisors (manage_all permission holders) for high/critical
  if p_severity in ('high', 'critical') then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'risk.flag.created', 'risk_flag', v_flag_id, u.id,
           jsonb_build_object(
             'title', 'New risk flag: ' || p_severity,
             'message', 'Risk flag ' || v_reference || ' was created',
             'flag_id', v_flag_id,
             'reference', v_reference,
             'severity', p_severity::text
           )
    from public.profiles u
    where public.has_permission(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;

  return v_flag_id;
end;
$$;

grant execute on function public.create_risk_flag to authenticated;
revoke execute on function public.create_risk_flag from anon, public;
grant execute on function public.create_risk_flag to service_role;

-- ---------------------------------------------------------------------------
-- 10. RPC: add_risk_note
-- ---------------------------------------------------------------------------
create or replace function public.add_risk_note(
  p_flag_id     uuid,
  p_body        text,
  p_visibility  public.risk_note_visibility default 'public'
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_flag    public.risk_flags;
  v_note_id uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'Note body required'; end if;
  if length(p_body) > 5000 then raise exception 'Note too long (max 5000 chars)'; end if;

  select * into v_flag from public.risk_flags where id = p_flag_id for update;
  if not found then raise exception 'Risk flag not found'; end if;

  -- Authorization: assigned investigator OR risk.flags.read permission holder
  if v_flag.assigned_to <> v_actor
     and not public.has_permission(v_actor, 'risk.flags.read')
  then
    raise exception 'Not authorized to add notes to this flag';
  end if;

  -- Internal notes require manage_all permission
  if p_visibility = 'internal' then
    if not public.has_permission(v_actor, 'risk.flags.manage_all') then
      raise exception 'Not authorized to add internal notes';
    end if;
  end if;

  insert into public.risk_notes (flag_id, author_id, body, visibility)
  values (p_flag_id, v_actor, p_body, p_visibility)
  returning id into v_note_id;

  update public.risk_flags set updated_at = now() where id = p_flag_id;

  -- Audit (always — internal notes are audited but NOT notified)
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'risk.flag.investigated', v_actor, 'risk_flag', p_flag_id, 'info',
    jsonb_build_object('note_id', v_note_id, 'visibility', p_visibility::text, 'action', 'note_added')
  );

  return v_note_id;
end;
$$;

grant execute on function public.add_risk_note to authenticated;
revoke execute on function public.add_risk_note from anon, public;
grant execute on function public.add_risk_note to service_role;

-- ---------------------------------------------------------------------------
-- 11. RPC: change_risk_flag_status
-- ---------------------------------------------------------------------------
-- Handles transitions: open → investigating → escalated → resolved/dismissed.
-- Each transition requires appropriate permission.
create or replace function public.change_risk_flag_status(
  p_flag_id    uuid,
  p_new_status public.risk_flag_status,
  p_reason     text default null,
  p_assigned_to uuid default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_flag    public.risk_flags;
  v_audit_action text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_flag from public.risk_flags where id = p_flag_id for update;
  if not found then raise exception 'Risk flag not found'; end if;

  -- Authorization
  if v_flag.assigned_to <> v_actor
     and not public.has_permission(v_actor, 'risk.flags.investigate')
     and not public.has_permission(v_actor, 'risk.flags.resolve')
  then
    raise exception 'Not authorized to change this flag';
  end if;

  -- Transition rules
  case p_new_status::text
    when 'investigating' then
      if not public.has_permission(v_actor, 'risk.flags.investigate') then
        raise exception 'Not authorized to investigate flags';
      end if;
      -- Optionally assign
      if p_assigned_to is not null then
        update public.risk_flags set assigned_to = p_assigned_to, updated_at = now() where id = p_flag_id;
      end if;
    when 'escalated' then
      if not public.has_permission(v_actor, 'risk.flags.investigate') then
        raise exception 'Not authorized to escalate flags';
      end if;
    when 'resolved' then
      if not public.has_permission(v_actor, 'risk.flags.resolve') then
        raise exception 'Not authorized to resolve flags';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Resolution reason required';
      end if;
    when 'dismissed' then
      if not public.has_permission(v_actor, 'risk.flags.resolve') then
        raise exception 'Not authorized to dismiss flags';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Dismissal reason required';
      end if;
    else
      raise exception 'Invalid target status';
  end case;

  if v_flag.status = p_new_status then
    raise exception 'Flag already in requested status';
  end if;

  if p_reason is not null and length(p_reason) > 2000 then
    raise exception 'Reason too long (max 2000 chars)';
  end if;

  -- Update flag
  update public.risk_flags
  set status = p_new_status,
      resolved_at = case when p_new_status in ('resolved','dismissed') then now() else resolved_at end,
      resolved_by = case when p_new_status in ('resolved','dismissed') then v_actor else resolved_by end,
      resolution_note = case when p_new_status in ('resolved','dismissed') then coalesce(p_reason, resolution_note) else resolution_note end,
      updated_at = now()
  where id = p_flag_id;

  -- Status history
  insert into public.risk_status_history (flag_id, from_status, to_status, changed_by, reason)
  values (p_flag_id, v_flag.status, p_new_status, v_actor, p_reason);

  v_audit_action := case p_new_status::text
    when 'escalated' then 'risk.flag.escalated'
    when 'resolved' then 'risk.flag.resolved'
    when 'dismissed' then 'risk.flag.dismissed'
    else 'risk.flag.investigated'
  end;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    v_audit_action, v_actor, 'risk_flag', p_flag_id,
    case p_new_status::text when 'escalated' then 'warning' else 'info' end,
    jsonb_build_object('from_status', v_flag.status::text, 'to_status', p_new_status::text, 'reason', p_reason)
  );

  -- Notify supervisors on escalation
  if p_new_status = 'escalated' then
    insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
    select 'risk.flag.escalated', 'risk_flag', p_flag_id, u.id,
           jsonb_build_object('title', 'Risk flag escalated', 'message', 'Risk flag ' || v_flag.reference || ' was escalated', 'flag_id', p_flag_id)
    from public.profiles u
    where public.has_permission(u.id, 'risk.flags.manage_all') and u.account_status = 'active';
  end if;
end;
$$;

grant execute on function public.change_risk_flag_status to authenticated;
revoke execute on function public.change_risk_flag_status from anon, public;
grant execute on function public.change_risk_flag_status to service_role;

-- ===========================================================================
-- End of migration 0057
-- ===========================================================================
