-- ===========================================================================
-- NetLodge Schema Migration — Part 36: Dispute Resolution State Machine
-- ===========================================================================
-- Implements the dispute resolution state machine documented in
-- NETLODGE_WORKFLOW_AND_STATE_MACHINES.md (Deliverable D, §14).
--
-- This migration:
--   1. Adds escalated_to and escalated_at columns to the disputes table
--      (for tracking escalation without changing the dispute_status enum).
--   2. Adds a transition_dispute RPC that enforces the state machine:
--        open → under_investigation → evidence_requested → under_investigation
--              → resolved_in_favor_of_student | resolved_in_favor_of_landlord
--              → closed
--      With escalation tracked via escalated_to + escalated_at columns.
--   3. Each transition is:
--        - Role-gated (finance_admin or super_admin; super_admin required
--          to resolve an escalated dispute)
--        - Atomic (single transaction)
--        - Audit-logged (audit_logs entry with before/after state)
--        - Notification-triggering (handled at the API layer, not the RPC)
--   4. Adds dispute_transitions table for full audit history.
--
-- Related user stories:
--   NL-G-DISP-001 — File a dispute (student or landlord)
--   NL-G-DISP-002 — Investigate and resolve dispute
--
-- Closes gap GA-ADMIN-002 from NETLODGE_IMPLEMENTATION_GAP_ANALYSIS.md.
-- ===========================================================================

-- ===========================================================================
-- 1. Add escalation tracking columns to disputes table
-- ===========================================================================

alter table public.disputes
  add column if not exists escalated_to text,
  add column if not exists escalated_at timestamptz,
  add column if not exists sla_deadline timestamptz;

-- Index for SLA cron queries (find disputes approaching SLA breach)
create index if not exists idx_disputes_sla_deadline
  on public.disputes(sla_deadline)
  where status in ('open', 'under_investigation', 'evidence_requested');

-- Index for status-based filtering
create index if not exists idx_disputes_status
  on public.disputes(status);

-- Index for escalated_to lookup (super_admin escalation queue)
create index if not exists idx_disputes_escalated_to
  on public.disputes(escalated_to)
  where escalated_to is not null;

-- ===========================================================================
-- 2. Dispute transitions audit table (immutable, like audit_logs)
-- ===========================================================================

create table if not exists public.dispute_transitions (
  id uuid primary key default uuid_generate_v4(),
  dispute_id uuid not null references public.disputes(id) on delete restrict,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null,  -- 'open_investigation', 'request_evidence', 'resolve_student', 'resolve_landlord', 'escalate', 'close'
  from_status public.dispute_status,
  to_status public.dispute_status not null,
  reason text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_dispute_transitions_dispute_id
  on public.dispute_transitions(dispute_id, created_at desc);

-- Make dispute_transitions immutable (same pattern as audit_logs and
-- ledger_entries: per-table trigger functions, not a generic prevent_update).
create or replace function public.prevent_dispute_transitions_update()
returns trigger
language plpgsql
as $$
begin
  raise exception 'dispute_transitions rows are immutable — cannot UPDATE'
    using errcode = 'P0001';
end;
$$;

create or replace function public.prevent_dispute_transitions_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception 'dispute_transitions rows are immutable — cannot DELETE'
    using errcode = 'P0001';
end;
$$;

drop trigger if exists prevent_dispute_transitions_update on public.dispute_transitions;
create trigger prevent_dispute_transitions_update
  before update on public.dispute_transitions
  for each row execute function public.prevent_dispute_transitions_update();

drop trigger if exists prevent_dispute_transitions_delete on public.dispute_transitions;
create trigger prevent_dispute_transitions_delete
  before delete on public.dispute_transitions
  for each row execute function public.prevent_dispute_transitions_delete();

-- ===========================================================================
-- 3. transition_dispute RPC
-- ===========================================================================
-- Atomically transition a dispute through its state machine.
-- All checks happen server-side — clients cannot bypass.

create or replace function public.transition_dispute(
  p_dispute_id uuid,
  p_action text,
  p_reason text default null,
  p_escalate_to text default null,
  p_metadata jsonb default null
)
returns public.dispute_status
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dispute public.disputes;
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_is_finance_admin boolean := false;
  v_is_super_admin boolean := false;
  v_new_status public.dispute_status;
  v_old_status public.dispute_status;
  v_sla_deadline_interval interval := '7 days';
begin
  -- ---------- Authorization ----------
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select array_agg(role) into v_user_roles
  from public.user_roles
  where user_id = v_user;

  v_is_finance_admin := v_user_roles ? 'finance_admin';
  v_is_super_admin := v_user_roles ? 'super_admin';

  -- Must be finance_admin or super_admin to transition
  if not (v_is_finance_admin or v_is_super_admin) then
    raise exception 'Not authorized: requires finance_admin or super_admin role'
      using errcode = '42501';
  end if;

  -- ---------- Load dispute (FOR UPDATE lock to serialize concurrent transitions) ----------
  select * into v_dispute
  from public.disputes
  where id = p_dispute_id
  for update;

  if not found then
    raise exception 'Dispute not found' using errcode = 'P0002';
  end if;

  v_old_status := v_dispute.status;

  -- ---------- Validate action + state transition ----------
  --
  -- State machine:
  --   open → under_investigation (action: open_investigation)
  --   under_investigation → evidence_requested (action: request_evidence, reason required)
  --   evidence_requested → under_investigation (action: resume_investigation)
  --   under_investigation → resolved_in_favor_of_student (action: resolve_student, reason required)
  --   under_investigation → resolved_in_favor_of_landlord (action: resolve_landlord, reason required)
  --   resolved_in_favor_of_student → closed (action: close)
  --   resolved_in_favor_of_landlord → closed (action: close)
  --   under_investigation → escalated (action: escalate, escalate_to required)
  --   escalated → resolved_in_favor_of_student (action: resolve_student, super_admin only)
  --   escalated → resolved_in_favor_of_landlord (action: resolve_landlord, super_admin only)
  --
  -- Note: 'escalated' is tracked via escalated_to column, NOT via the
  -- dispute_status enum (which only has 6 states). An escalated dispute
  -- has status = 'under_investigation' but escalated_to IS NOT NULL.
  -- Resolving an escalated dispute requires super_admin.

  case p_action
    when 'open_investigation' then
      if v_old_status <> 'open' then
        raise exception 'Cannot open investigation from status %', v_old_status
          using errcode = 'P0003';
      end if;
      v_new_status := 'under_investigation'::public.dispute_status;

    when 'request_evidence' then
      if v_old_status not in ('under_investigation') then
        raise exception 'Cannot request evidence from status %', v_old_status
          using errcode = 'P0003';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Reason is required when requesting evidence'
          using errcode = '23502';
      end if;
      v_new_status := 'evidence_requested'::public.dispute_status;

    when 'resume_investigation' then
      if v_old_status <> 'evidence_requested' then
        raise exception 'Cannot resume investigation from status %', v_old_status
          using errcode = 'P0003';
      end if;
      v_new_status := 'under_investigation'::public.dispute_status;

    when 'resolve_student' then
      if v_old_status not in ('under_investigation', 'evidence_requested') then
        raise exception 'Cannot resolve in favour of student from status %', v_old_status
          using errcode = 'P0003';
      end if;
      -- If dispute is escalated, only super_admin can resolve
      if v_dispute.escalated_to is not null and not v_is_super_admin then
        raise exception 'Escalated disputes can only be resolved by super_admin'
          using errcode = '42501';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Resolution reason is required'
          using errcode = '23502';
      end if;
      v_new_status := 'resolved_in_favor_of_student'::public.dispute_status;

    when 'resolve_landlord' then
      if v_old_status not in ('under_investigation', 'evidence_requested') then
        raise exception 'Cannot resolve in favour of landlord from status %', v_old_status
          using errcode = 'P0003';
      end if;
      -- If dispute is escalated, only super_admin can resolve
      if v_dispute.escalated_to is not null and not v_is_super_admin then
        raise exception 'Escalated disputes can only be resolved by super_admin'
          using errcode = '42501';
      end if;
      if p_reason is null or btrim(p_reason) = '' then
        raise exception 'Resolution reason is required'
          using errcode = '23502';
      end if;
      v_new_status := 'resolved_in_favor_of_landlord'::public.dispute_status;

    when 'escalate' then
      if v_old_status not in ('under_investigation', 'evidence_requested') then
        raise exception 'Cannot escalate from status %', v_old_status
          using errcode = 'P0003';
      end if;
      if p_escalate_to is null or p_escalate_to not in ('super_admin', 'finance_admin') then
        raise exception 'escalate_to must be "super_admin" or "finance_admin"'
          using errcode = '23502';
      end if;
      -- Status stays 'under_investigation'; escalation tracked via columns
      v_new_status := v_old_status;

    when 'close' then
      if v_old_status not in ('resolved_in_favor_of_student', 'resolved_in_favor_of_landlord') then
        raise exception 'Cannot close from status %', v_old_status
          using errcode = 'P0003';
      end if;
      v_new_status := 'closed'::public.dispute_status;

    else
      raise exception 'Unknown action: %', p_action using errcode = '22023';
  end case;

  -- ---------- Apply the transition ----------
  update public.disputes
    set
      status = v_new_status,
      resolved_at = case when p_action in ('resolve_student', 'resolve_landlord') then now() else resolved_at end,
      resolved_by = case when p_action in ('resolve_student', 'resolve_landlord') then v_user else resolved_by end,
      resolution_notes = case
        when p_action in ('resolve_student', 'resolve_landlord') then p_reason
        else resolution_notes
      end,
      escalated_to = case when p_action = 'escalate' then p_escalate_to else escalated_to end,
      escalated_at = case when p_action = 'escalate' then now() else escalated_at end,
      -- Set SLA deadline when investigation opens (7-day SLA for resolution)
      sla_deadline = case
        when p_action = 'open_investigation' then now() + v_sla_deadline_interval
        when p_action in ('resolve_student', 'resolve_landlord') then null
        else sla_deadline
      end,
      updated_at = now()
    where id = p_dispute_id;

  -- ---------- Insert dispute_transitions audit row ----------
  insert into public.dispute_transitions (
    dispute_id, actor_id, action, from_status, to_status, reason, metadata
  ) values (
    p_dispute_id, v_user, p_action, v_old_status, v_new_status, p_reason, p_metadata
  );

  -- ---------- Insert audit_logs entry (platform-wide audit trail) ----------
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, before_state, after_state, reason
  ) values (
    v_user,
    'dispute_' || p_action,
    'dispute',
    p_dispute_id::text,
    jsonb_build_object('status', v_old_status::text, 'escalated_to', v_dispute.escalated_to),
    jsonb_build_object('status', v_new_status::text, 'escalated_to',
      case when p_action = 'escalate' then p_escalate_to else v_dispute.escalated_to end),
    p_reason
  );

  return v_new_status;
end;
$$;

-- Revoke anon execute
revoke execute on function public.transition_dispute(uuid, text, text, text, jsonb) from anon;

-- ===========================================================================
-- 4. create_dispute RPC
-- ===========================================================================
-- Allows a student or landlord involved in a booking to file a dispute.
-- Validates that the caller is a participant in the booking.

create or replace function public.create_dispute(
  p_booking_id uuid,
  p_subject text,
  p_description text,
  p_amount_kobe bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_user uuid := auth.uid();
  v_user_roles text[];
  v_dispute_id uuid;
  v_reference text;
  v_amount bigint;
  v_student_id uuid;
  v_landlord_id uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Load booking with lock
  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  -- Get user roles
  select array_agg(role) into v_user_roles
  from public.user_roles
  where user_id = v_user;

  -- Determine student_id and landlord_id from booking + property
  select b.student_id, p.landlord_id
  into v_student_id, v_landlord_id
  from public.bookings b
  join public.rentable_units ru on ru.id = b.unit_id
  join public.properties p on p.id = ru.property_id
  where b.id = p_booking_id;

  -- Caller must be either the student or the landlord (or admin)
  if v_user <> v_student_id and v_user <> v_landlord_id
     and not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized: you can only file disputes for your own bookings'
      using errcode = '42501';
  end if;

  -- Determine amount: if not provided, use the booking amount
  v_amount := coalesce(p_amount_kobe, v_booking.outstanding_kobe, 0);

  -- Generate a unique reference (DIS-YYYYMMDD-XXXX)
  v_reference := 'DIS-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(md5(random()::text) from 1 for 6));

  -- Insert the dispute
  insert into public.disputes (
    reference, booking_id, student_id, landlord_id, subject, description,
    status, amount_kobe
  ) values (
    v_reference, p_booking_id, v_student_id, v_landlord_id, p_subject,
    p_description, 'open'::public.dispute_status, v_amount
  )
  returning id into v_dispute_id;

  -- Freeze payouts associated with the booking
  update public.payouts
    set status = 'on_hold'::public.payout_status,
        updated_at = now()
    where booking_id = p_booking_id
      and status in ('eligible', 'pending');

  -- Audit log
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, after_state, reason
  ) values (
    v_user,
    'dispute_filed',
    'dispute',
    v_dispute_id::text,
    jsonb_build_object('booking_id', p_booking_id, 'amount_kobo', v_amount, 'reference', v_reference),
    p_subject
  );

  -- Insert initial transition record
  insert into public.dispute_transitions (
    dispute_id, actor_id, action, to_status, reason
  ) values (
    v_dispute_id, v_user, 'filed', 'open'::public.dispute_status, p_subject
  );

  return v_dispute_id;
end;
$$;

revoke execute on function public.create_dispute(uuid, text, text, bigint) from anon;

-- ===========================================================================
-- 5. RLS policies for new table
-- ===========================================================================

alter table public.dispute_transitions enable row level security;

-- Officers + finance + super_admin can read dispute transitions
drop policy if exists "dispute_transitions admin read" on public.dispute_transitions;
create policy "dispute_transitions admin read"
  on public.dispute_transitions for select to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('verification_officer', 'finance_admin', 'super_admin', 'support_staff')
    )
  );

-- No one can insert/update/delete directly — only via the SECURITY DEFINER
-- transition_dispute RPC (which inserts rows as the auth.uid() user).
-- The prevent_update/prevent_delete triggers block UPDATE/DELETE anyway.
drop policy if exists "dispute_transitions no direct insert" on public.dispute_transitions;
create policy "dispute_transitions no direct insert"
  on public.dispute_transitions for insert to authenticated
  with check (false);

-- ===========================================================================
-- 6. Update disputes table RLS to allow participants to read their disputes
-- ===========================================================================
-- (Existing policies from 0001/0003 should already cover this; adding
-- explicit participant-read policy for clarity.)

drop policy if exists "Disputes: participants can read own" on public.disputes;
create policy "Disputes: participants can read own"
  on public.disputes for select to authenticated
  using (
    student_id = auth.uid()
    or landlord_id = auth.uid()
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('finance_admin', 'super_admin', 'support_staff', 'verification_officer')
    )
  );

-- Students + landlords can insert their own disputes (creates a row,
-- then the create_dispute RPC handles the rest atomically).
drop policy if exists "Disputes: participants can create" on public.disputes;
create policy "Disputes: participants can create"
  on public.disputes for insert to authenticated
  with check (
    student_id = auth.uid()
    or landlord_id = auth.uid()
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('super_admin', 'support_staff')
    )
  );

-- Only finance_admin / super_admin can update dispute status (and only
-- via direct update — the RPC is the preferred path).
drop policy if exists "Disputes: admin update only" on public.disputes;
create policy "Disputes: admin update only"
  on public.disputes for update to authenticated
  using (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('finance_admin', 'super_admin')
    )
  )
  with check (
    exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('finance_admin', 'super_admin')
    )
  );

-- ===========================================================================
-- 7. Dispute evidence RLS (file uploads from participants)
-- ===========================================================================

alter table public.dispute_evidence enable row level security;

drop policy if exists "Dispute evidence: participants read own" on public.dispute_evidence;
create policy "Dispute evidence: participants read own"
  on public.dispute_evidence for select to authenticated
  using (
    uploader_id = auth.uid()
    or exists (
      select 1 from public.disputes d
      where d.id = dispute_evidence.dispute_id
      and (d.student_id = auth.uid() or d.landlord_id = auth.uid())
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
      and ur.role in ('finance_admin', 'super_admin', 'support_staff', 'verification_officer')
    )
  );

drop policy if exists "Dispute evidence: participants insert own" on public.dispute_evidence;
create policy "Dispute evidence: participants insert own"
  on public.dispute_evidence for insert to authenticated
  with check (
    uploader_id = auth.uid()
    and exists (
      select 1 from public.disputes d
      where d.id = dispute_evidence.dispute_id
      and (d.student_id = auth.uid() or d.landlord_id = auth.uid())
    )
  );

-- ===========================================================================
-- 8. Comment
-- ===========================================================================

comment on table public.disputes is
  'Disputes filed by students or landlords against a booking. State machine enforced via transition_dispute RPC.';
comment on table public.dispute_transitions is
  'Immutable audit log of dispute state transitions. prevent-update and prevent-delete triggers enforce immutability.';
comment on function public.transition_dispute(uuid, text, text, text, jsonb) is
  'Atomically transition a dispute through its state machine. Role-gated (finance_admin/super_admin). Audit-logged.';
comment on function public.create_dispute(uuid, text, text, bigint) is
  'File a new dispute. Caller must be a booking participant (student or landlord). Freezes associated payouts.';
