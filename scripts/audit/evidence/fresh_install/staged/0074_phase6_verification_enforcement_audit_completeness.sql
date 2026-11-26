-- ===========================================================================
-- NetLodge — Migration 0074: Phase 6 — Verification status enforcement +
-- audit log previous_value completeness
-- ===========================================================================
-- Addresses 2 partial implementation findings from the RBAC blueprint audit:
--
--   1. Verification status enforcement (Rule 5 — PARTIAL):
--      is_verified() helper exists but was NOT consulted by RLS policies
--      or RPCs for most operations. Students could book without KYC;
--      landlords could create properties without verification; payout
--      requests were not gated on verification.
--
--      This migration adds BEFORE INSERT triggers on bookings and
--      property_ownerships that enforce is_verified() at the DB level
--      (defense-in-depth — works regardless of which code path performs
--      the insert). For request_payout, the check is added inside the
--      RPC because the party_type determines which verification type
--      to check.
--
--   2. Audit log previous_value (Rule 8 — PARTIAL):
--      The approve_payout_request, reject_payout_request,
--      approve_refund_request, and reject_refund_request RPCs captured
--      the NEW state in audit_logs.new_value but did NOT capture the
--      PREVIOUS state in audit_logs.previous_value. This made it
--      impossible to audit what changed (e.g. status pending → approved).
--
--      This migration CREATE OR REPLACEs those 4 RPCs to include
--      previous_value (the full row state before the UPDATE) in the
--      audit log INSERT.
--
-- All changes idempotent. TEST-only. No production resources touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1a. Trigger function: verify student is KYC-approved before booking
-- ---------------------------------------------------------------------------
-- Fires BEFORE INSERT on public.bookings. Checks that the student_id
-- on the new row has is_verified(student) = true. The create_booking RPC
-- (0032) already checks has_permission('student.bookings.create') — this
-- trigger adds the verification gate as defense-in-depth.

create or replace function public.check_student_verified_for_booking()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_verified(new.student_id, 'student') then
    raise exception 'Student verification required before booking. Please complete your KYC verification.';
  end if;
  return new;
end;
$$;

grant execute on function public.check_student_verified_for_booking() to service_role;
revoke execute on function public.check_student_verified_for_booking() from anon, public, authenticated;

drop trigger if exists bookings_verify_student_before_insert on public.bookings;
create trigger bookings_verify_student_before_insert
  before insert on public.bookings
  for each row execute function public.check_student_verified_for_booking();

-- ---------------------------------------------------------------------------
-- 1b. Trigger function: verify landlord is KYC-approved before property
--     ownership is created
-- ---------------------------------------------------------------------------
-- Fires BEFORE INSERT on public.property_ownerships. Checks that the
-- landlord_user_id has is_verified(landlord) = true. The
-- create_property_with_ownership RPC (0024) already checks
-- has_permission('landlord.properties.create') — this trigger adds the
-- verification gate.

create or replace function public.check_landlord_verified_for_ownership()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_verified(new.landlord_user_id, 'landlord') then
    raise exception 'Landlord verification required before creating properties. Please complete your KYC verification.';
  end if;
  return new;
end;
$$;

grant execute on function public.check_landlord_verified_for_ownership() to service_role;
revoke execute on function public.check_landlord_verified_for_ownership() from anon, public, authenticated;

drop trigger if exists ownerships_verify_landlord_before_insert on public.property_ownerships;
create trigger ownerships_verify_landlord_before_insert
  before insert on public.property_ownerships
  for each row execute function public.check_landlord_verified_for_ownership();

-- ---------------------------------------------------------------------------
-- 1c. request_payout — CREATE OR REPLACE with is_verified check
-- ---------------------------------------------------------------------------
-- For party_type='landlord', the requester must be a verified landlord.
-- For party_type='referrer', the requester must be verified as any role
-- (student, landlord, or agent) — referrer is a capability, not a
-- separate verification track.
--
-- Same signature as 0040 (bigint, payout_party_type, text, text) →
-- existing grants preserved.

create or replace function public.request_payout(
  p_amount_kobo bigint,
  p_party_type public.payout_party_type,
  p_bank_account_ref text default null,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_available   bigint;
  v_gross       bigint;
  v_pending     bigint;
  v_approved    bigint;
  v_paid        bigint;
  v_payout_id   uuid;
  v_perm        text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  v_perm := case when p_party_type = 'landlord' then 'landlord.finance.payout.request'
                 else 'referrer.finance.payout.request' end;
  if not public.has_permission(v_actor, v_perm) then
    raise exception 'Missing permission: %', v_perm;
  end if;

  -- Phase 6: Verification gate.
  -- Landlord payouts require landlord verification.
  -- Referrer payouts require any verification (student/landlord/agent).
  if p_party_type = 'landlord' then
    if not public.is_verified(v_actor, 'landlord') then
      raise exception 'Landlord verification required to request payouts. Please complete your KYC verification.';
    end if;
  else
    if not (public.is_verified(v_actor, 'student')
            or public.is_verified(v_actor, 'landlord')
            or public.is_verified(v_actor, 'agent')) then
      raise exception 'Account verification required to request payouts. Please complete your KYC verification.';
    end if;
  end if;

  if p_amount_kobo <= 0 then raise exception 'Amount must be positive'; end if;

  perform pg_advisory_xact_lock(hashtext(v_actor::text || p_party_type::text));

  select * into v_gross, v_pending, v_approved, v_paid, v_available
  from public.get_user_balance(v_actor, p_party_type);

  if p_amount_kobo > v_available then
    raise exception 'Payout amount exceeds available balance (available: % kobo)', v_available;
  end if;

  insert into public.payout_requests (
    request_user_id, party_type, amount_kobo, status, bank_account_ref, notes
  ) values (
    v_actor, p_party_type, p_amount_kobo, 'pending', p_bank_account_ref, p_notes
  ) returning id into v_payout_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'finance.payout_requested', v_actor, 'payout_request', v_payout_id, 'info',
    jsonb_build_object('amount_kobo', p_amount_kobo, 'party_type', p_party_type, 'available_before', v_available)
  );

  return v_payout_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2a. approve_payout_request — CREATE OR REPLACE with previous_value
-- ---------------------------------------------------------------------------
-- Same signature (uuid). Adds previous_value to the audit INSERT,
-- capturing the full payout_requests row state before the UPDATE.

create or replace function public.approve_payout_request(
  p_payout_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;

  if v_payout.request_user_id = v_actor then
    raise exception 'Cannot approve your own payout request';
  end if;

  if v_payout.status <> 'pending' then
    raise exception 'Payout request is not pending (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'approved', reviewed_by = v_actor, reviewed_at = now(), updated_at = now()
  where id = p_payout_id;

  -- Phase 6: include previous_value (full row before update) in audit.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'finance.payout_approved', v_actor, 'payout_request', p_payout_id, 'info',
    jsonb_build_object(
      'status', v_payout.status,
      'reviewed_by', v_payout.reviewed_by,
      'reviewed_at', v_payout.reviewed_at
    ),
    jsonb_build_object(
      'status', 'approved',
      'reviewed_by', v_actor
    )
  );

  return p_payout_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2b. reject_payout_request — CREATE OR REPLACE with previous_value
-- ---------------------------------------------------------------------------

create or replace function public.reject_payout_request(
  p_payout_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.status <> 'pending' then
    raise exception 'Payout request is not pending (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), rejection_reason = p_reason, updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'finance.payout_rejected', v_actor, 'payout_request', p_payout_id, 'warning',
    jsonb_build_object(
      'status', v_payout.status,
      'reviewed_by', v_payout.reviewed_by,
      'reviewed_at', v_payout.reviewed_at
    ),
    jsonb_build_object(
      'status', 'rejected',
      'reason', p_reason,
      'reviewed_by', v_actor
    )
  );

  return p_payout_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2c. approve_refund_request — CREATE OR REPLACE with previous_value
-- ---------------------------------------------------------------------------

create or replace function public.approve_refund_request(
  p_refund_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;

  if v_refund.requested_by = v_actor then
    raise exception 'Cannot approve your own refund request';
  end if;

  if v_refund.status <> 'pending' then
    raise exception 'Refund is not pending (status: %)', v_refund.status;
  end if;

  update public.refunds
  set status = 'approved',
      approved_by = v_actor,
      approved_at = now(),
      decision_reason = p_reason
  where id = p_refund_id;

  -- Phase 6: include previous_value in audit.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'refund.approved',
    v_actor,
    'refund',
    p_refund_id,
    'warning',
    jsonb_build_object(
      'status', v_refund.status,
      'approved_by', v_refund.approved_by,
      'approved_at', v_refund.approved_at
    ),
    jsonb_build_object(
      'status', 'approved',
      'reason', p_reason,
      'approved_by', v_actor
    )
  );

  return p_refund_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2d. reject_refund_request — CREATE OR REPLACE with previous_value
-- ---------------------------------------------------------------------------

create or replace function public.reject_refund_request(
  p_refund_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;

  if v_refund.requested_by = v_actor then
    raise exception 'Cannot reject your own refund request';
  end if;

  if v_refund.status <> 'pending' then
    raise exception 'Refund is not pending (status: %)', v_refund.status;
  end if;

  update public.refunds
  set status = 'rejected',
      rejected_by = v_actor,
      rejected_at = now(),
      rejection_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value
  )
  values (
    'refund.rejected',
    v_actor,
    'refund',
    p_refund_id,
    'warning',
    jsonb_build_object(
      'status', v_refund.status,
      'rejected_by', v_refund.rejected_by,
      'rejected_at', v_refund.rejected_at
    ),
    jsonb_build_object(
      'status', 'rejected',
      'reason', p_reason,
      'rejected_by', v_actor
    )
  );

  return p_refund_id;
end;
$$;

-- Done.
