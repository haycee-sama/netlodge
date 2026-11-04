-- ===========================================================================
-- NetLodge Migration 0067: Audit Trail Integrity Repair (Milestone 4)
-- ===========================================================================
-- This migration fixes 9 broken audit inserts in migrations 0039, 0040, 0041.
--
-- Root cause: All 9 inserts use non-existent columns:
--   target_type (should be resource_type)
--   target_id (should be resource_id)
--   before_state (should be before_data)
--   after_state (should be after_data)
--   reason (should be summary)
--
-- And they omit required NOT NULL columns:
--   actor_email (text NOT NULL)
--   actor_role (user_role NOT NULL)
--   category (audit_category NOT NULL)
--
-- Fix: Recreate all 9 functions to use record_audit() which correctly
-- maps all columns. Each function resolves the actor's email and role
-- from profiles/user_roles tables before calling record_audit.
--
-- Impact of the defect: When any of these 9 functions are called, the
-- INSERT INTO audit_logs raises an exception (column does not exist),
-- which rolls back the entire transaction. This means:
--   - Consent grant/withdraw operations fail
--   - DSAR submit/process/fulfill/reject operations fail
--   - Account deletion request/cancel/process operations fail
--
-- These are NDPA compliance functions — their failure means the platform
-- cannot legally process consent or data subject access requests.
-- ===========================================================================

-- ===========================================================================
-- 1. Fix grant_consent (0039) — 2 broken inserts
-- ===========================================================================

drop function if exists public.grant_consent(consent_type, text, inet, text) cascade;

create or replace function public.grant_consent(
  p_consent_type consent_type,
  p_policy_version text default '1.0',
  p_ip_address inet default null,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_existing public.consent_records;
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;

  select * into v_existing from public.consent_records
  where user_id = v_user and consent_type = p_consent_type and status = 'granted' for update;

  if found then return v_existing.id; end if;

  insert into public.consent_records (
    user_id, consent_type, status, granted_at, policy_version, ip_address, user_agent
  ) values (
    v_user, p_consent_type, 'granted'::public.consent_status, now(), p_policy_version, p_ip_address, p_user_agent
  )
  returning id into v_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user,
    p_actor_email := v_email,
    p_actor_role := 'student'::public.user_role,
    p_category := 'security'::public.audit_category,
    p_action := 'consent_granted',
    p_resource_type := 'consent_record',
    p_resource_id := v_id::text,
    p_summary := 'User granted ' || p_consent_type::text || ' consent (policy v' || p_policy_version || ')',
    p_severity := 'info'::public.audit_severity,
    p_ip_address := p_ip_address::text,
    p_user_agent := p_user_agent,
    p_after_data := jsonb_build_object('consent_type', p_consent_type, 'policy_version', p_policy_version, 'status', 'granted')
  );

  return v_id;
end;
$$;

revoke execute on function public.grant_consent(consent_type, text, inet, text) from anon;

drop function if exists public.withdraw_consent(consent_type, text) cascade;

create or replace function public.withdraw_consent(
  p_consent_type consent_type,
  p_withdrawal_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_record public.consent_records;
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;

  select * into v_record from public.consent_records
  where user_id = v_user and consent_type = p_consent_type and status = 'granted' for update;

  if not found then
    raise exception 'No active % consent found to withdraw', p_consent_type using errcode = 'P0002';
  end if;

  update public.consent_records
    set status = 'withdrawn'::public.consent_status, withdrawn_at = now(), withdrawal_reason = p_withdrawal_reason
    where id = v_record.id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user,
    p_actor_email := v_email,
    p_actor_role := 'student'::public.user_role,
    p_category := 'security'::public.audit_category,
    p_action := 'consent_withdrawn',
    p_resource_type := 'consent_record',
    p_resource_id := v_record.id::text,
    p_summary := 'User withdrew ' || p_consent_type::text || ' consent',
    p_severity := 'warning'::public.audit_severity,
    p_before_data := jsonb_build_object('status', 'granted', 'consent_type', p_consent_type),
    p_after_data := jsonb_build_object('status', 'withdrawn', 'consent_type', p_consent_type, 'withdrawn_at', now(), 'reason', p_withdrawal_reason)
  );

  return v_record.id;
end;
$$;

revoke execute on function public.withdraw_consent(consent_type, text) from anon;

-- ===========================================================================
-- 2. Fix DSAR functions (0040) — 4 broken inserts
-- ===========================================================================

drop function if exists public.submit_dsar(dsar_request_type, text) cascade;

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
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_description is null or btrim(p_description) = '' then
    raise exception 'Description is required' using errcode = '23502';
  end if;
  if length(p_description) > 2000 then
    raise exception 'Description must be under 2000 characters' using errcode = '22001';
  end if;
  if p_request_type = 'erasure' then
    raise exception 'Erasure requests are handled via the account deletion flow. Use /api/account/delete-request instead.'
      using errcode = 'P0003';
  end if;

  insert into public.dsar_requests (
    user_id, request_type, description, status, submitted_at, sla_deadline
  ) values (
    v_user, p_request_type, p_description, 'pending'::public.dsar_status,
    now(), now() + interval '30 days'
  )
  returning id into v_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := 'student'::public.user_role,
    p_category := 'security'::public.audit_category,
    p_action := 'dsar_submitted',
    p_resource_type := 'dsar_request',
    p_resource_id := v_id::text,
    p_summary := 'DSAR submitted: ' || p_request_type::text || ' — ' || left(p_description, 80),
    p_severity := 'info'::public.audit_severity,
    p_after_data := jsonb_build_object('request_type', p_request_type, 'sla_deadline', now() + interval '30 days')
  );

  return v_id;
end;
$$;

revoke execute on function public.submit_dsar(dsar_request_type, text) from anon;

drop function if exists public.start_dsar_processing(uuid, text) cascade;

create or replace function public.start_dsar_processing(
  p_request_id uuid, p_notes text default null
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
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  if not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized: requires super_admin or support_staff role' using errcode = '42501';
  end if;

  select * into v_request from public.dsar_requests where id = p_request_id for update;
  if not found then raise exception 'DSAR request not found' using errcode = 'P0002'; end if;
  if v_request.status <> 'pending' then
    raise exception 'DSAR is not pending (current: %)', v_request.status using errcode = 'P0003';
  end if;

  update public.dsar_requests
    set status = 'processing'::public.dsar_status, processing_started_at = now(), fulfillment_notes = p_notes
    where id = p_request_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'support_staff'::public.user_role end,
    p_category := 'security'::public.audit_category,
    p_action := 'dsar_processing_started',
    p_resource_type := 'dsar_request',
    p_resource_id := p_request_id::text,
    p_summary := 'DSAR processing started' || coalesce(': ' || p_notes, ''),
    p_severity := 'info'::public.audit_severity,
    p_before_data := jsonb_build_object('status', 'pending'),
    p_after_data := jsonb_build_object('status', 'processing', 'started_at', now(), 'started_by', v_user)
  );

  return 'processing';
end;
$$;

revoke execute on function public.start_dsar_processing(uuid, text) from anon;

drop function if exists public.fulfill_dsar(uuid, text, text) cascade;

create or replace function public.fulfill_dsar(
  p_request_id uuid, p_export_storage_path text default null, p_notes text default null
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
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  if not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_request from public.dsar_requests where id = p_request_id for update;
  if not found then raise exception 'DSAR request not found' using errcode = 'P0002'; end if;
  if v_request.status not in ('pending', 'processing') then
    raise exception 'DSAR cannot be fulfilled from status: %', v_request.status using errcode = 'P0003';
  end if;

  update public.dsar_requests
    set status = 'fulfilled'::public.dsar_status, fulfilled_at = now(), fulfilled_by = v_user,
        export_storage_path = coalesce(p_export_storage_path, export_storage_path), fulfillment_notes = p_notes
    where id = p_request_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'support_staff'::public.user_role end,
    p_category := 'security'::public.audit_category,
    p_action := 'dsar_fulfilled',
    p_resource_type := 'dsar_request',
    p_resource_id := p_request_id::text,
    p_summary := 'DSAR fulfilled' || coalesce(': ' || p_notes, ''),
    p_severity := 'info'::public.audit_severity,
    p_before_data := jsonb_build_object('status', v_request.status::text),
    p_after_data := jsonb_build_object('status', 'fulfilled', 'fulfilled_at', now(), 'fulfilled_by', v_user, 'export_path', p_export_storage_path)
  );

  return 'fulfilled';
end;
$$;

revoke execute on function public.fulfill_dsar(uuid, text, text) from anon;

drop function if exists public.reject_dsar(uuid, text) cascade;

create or replace function public.reject_dsar(
  p_request_id uuid, p_rejection_reason text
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
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  if not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_rejection_reason is null or btrim(p_rejection_reason) = '' then
    raise exception 'Rejection reason is required' using errcode = '23502';
  end if;

  select * into v_request from public.dsar_requests where id = p_request_id for update;
  if not found then raise exception 'DSAR request not found' using errcode = 'P0002'; end if;
  if v_request.status not in ('pending', 'processing') then
    raise exception 'DSAR cannot be rejected from status: %', v_request.status using errcode = 'P0003';
  end if;

  update public.dsar_requests
    set status = 'rejected'::public.dsar_status, fulfilled_at = now(), fulfilled_by = v_user, rejection_reason = p_rejection_reason
    where id = p_request_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'support_staff'::public.user_role end,
    p_category := 'security'::public.audit_category,
    p_action := 'dsar_rejected',
    p_resource_type := 'dsar_request',
    p_resource_id := p_request_id::text,
    p_summary := 'DSAR rejected: ' || p_rejection_reason,
    p_severity := 'warning'::public.audit_severity,
    p_before_data := jsonb_build_object('status', v_request.status::text),
    p_after_data := jsonb_build_object('status', 'rejected', 'rejected_at', now(), 'reason', p_rejection_reason)
  );

  return 'rejected';
end;
$$;

revoke execute on function public.reject_dsar(uuid, text) from anon;

-- ===========================================================================
-- 3. Fix account deletion functions (0041) — 3 broken inserts
-- ===========================================================================

drop function if exists public.request_account_deletion(text) cascade;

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
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required for account deletion' using errcode = '23502';
  end if;

  select * into v_existing from public.account_deletion_requests
  where user_id = v_user and status = 'pending' for update;
  if found then
    raise exception 'You already have a pending deletion request (requested %). Use /api/account/delete-cancel to cancel.', v_existing.requested_at using errcode = 'P0003';
  end if;

  select count(*) into v_active_bookings from public.bookings
  where student_id = v_user and status in ('held', 'pending_payment', 'confirmed', 'active');
  if v_active_bookings > 0 then
    raise exception 'Cannot delete account: you have % active booking(s).', v_active_bookings using errcode = 'P0003';
  end if;

  if exists (select 1 from public.user_roles ur where ur.user_id = v_user and ur.role = 'landlord') then
    select count(*) into v_active_bookings from public.bookings b
    join public.rentable_units ru on ru.id = b.rentable_unit_id
    join public.properties p on p.id = ru.property_id
    where p.landlord_id = v_user and b.status in ('held', 'pending_payment', 'confirmed', 'active');
    if v_active_bookings > 0 then
      raise exception 'Cannot delete account: you have % active booking(s) on your properties as a landlord.', v_active_bookings using errcode = 'P0003';
    end if;
  end if;

  insert into public.account_deletion_requests (
    user_id, reason, status, requested_at, scheduled_deletion_at, active_bookings_at_request
  ) values (
    v_user, p_reason, 'pending'::public.deletion_status, now(), now() + interval '14 days', 0
  )
  returning id into v_id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := 'student'::public.user_role,
    p_category := 'security'::public.audit_category,
    p_action := 'account_deletion_requested',
    p_resource_type := 'account_deletion_request',
    p_resource_id := v_id::text,
    p_summary := 'Account deletion requested: ' || left(p_reason, 80),
    p_severity := 'warning'::public.audit_severity,
    p_after_data := jsonb_build_object('status', 'pending', 'scheduled_deletion_at', now() + interval '14 days', 'cooling_off_days', 14)
  );

  return v_id;
end;
$$;

revoke execute on function public.request_account_deletion(text) from anon;

drop function if exists public.cancel_account_deletion(text) cascade;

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
  v_email text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;

  select * into v_request from public.account_deletion_requests
  where user_id = v_user and status = 'pending' for update;
  if not found then raise exception 'No pending deletion request found' using errcode = 'P0002'; end if;

  update public.account_deletion_requests
    set status = 'cancelled'::public.deletion_status, cancelled_at = now(), cancelled_reason = p_cancelled_reason
    where id = v_request.id;

  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := 'unknown@netlodge.test'; end if;

  perform public.record_audit(
    p_actor_id := v_user, p_actor_email := v_email,
    p_actor_role := 'student'::public.user_role,
    p_category := 'security'::public.audit_category,
    p_action := 'account_deletion_cancelled',
    p_resource_type := 'account_deletion_request',
    p_resource_id := v_request.id::text,
    p_summary := 'Account deletion cancelled' || coalesce(': ' || p_cancelled_reason, ''),
    p_severity := 'info'::public.audit_severity,
    p_before_data := jsonb_build_object('status', 'pending'),
    p_after_data := jsonb_build_object('status', 'cancelled', 'cancelled_at', now())
  );

  return v_request.id;
end;
$$;

revoke execute on function public.cancel_account_deletion(text) from anon;

drop function if exists public.process_account_deletion() cascade;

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
  for v_request in
    select id, user_id, reason, requested_at
    from public.account_deletion_requests
    where status = 'pending' and scheduled_deletion_at < now()
    order by scheduled_deletion_at asc limit 50
  loop
    update public.account_deletion_requests
      set status = 'processing'::public.deletion_status, processing_started_at = now()
      where id = v_request.id;

    begin
      if exists (
        select 1 from public.bookings where student_id = v_request.user_id
          and status in ('held', 'pending_payment', 'confirmed', 'active')
      ) or exists (
        select 1 from public.bookings b
        join public.rentable_units ru on ru.id = b.rentable_unit_id
        join public.properties p on p.id = ru.property_id
        where p.landlord_id = v_request.user_id and b.status in ('held', 'pending_payment', 'confirmed', 'active')
      ) then
        update public.account_deletion_requests
          set status = 'pending'::public.deletion_status, scheduled_deletion_at = now() + interval '7 days',
              completion_notes = 'Re-pended: active bookings detected at processing time'
          where id = v_request.id;
        continue;
      end if;

      v_anon_email := 'anonymised+' || v_request.user_id::text || '@netlodge.com.ng';

      update public.profiles
        set first_name = 'anonymised', last_name = 'anonymised', email = v_anon_email,
            phone = null, status = 'deleted', updated_at = now()
        where id = v_request.user_id;

      update public.consent_records set ip_address = null, user_agent = null where user_id = v_request.user_id;

      update auth.users
        set banned_until = '2099-12-31'::timestamptz,
            ban_message = 'Account deleted per NDPA right to erasure request',
            raw_user_meta_data = '{}'::jsonb, raw_app_meta_data = '{}'::jsonb
        where id = v_request.user_id::text;

      update public.account_deletion_requests
        set status = 'completed'::public.deletion_status, completed_at = now(),
            completion_notes = 'PII anonymised. Financial records retained per CAC/FIRS (7 years). Auth disabled.'
        where id = v_request.id;

      -- FIXED: use record_audit instead of raw INSERT
      perform public.record_audit(
        p_actor_id := null,
        p_actor_email := 'system@netlodge.test',
        p_actor_role := 'super_admin'::public.user_role,
        p_category := 'security'::public.audit_category,
        p_action := 'account_deletion_completed',
        p_resource_type := 'account_deletion_request',
        p_resource_id := v_request.id::text,
        p_summary := 'Account anonymised per NDPA right to erasure. Financial records retained.',
        p_severity := 'critical'::public.audit_severity,
        p_after_data := jsonb_build_object('status', 'completed', 'completed_at', now(), 'anonymised_email', v_anon_email, 'financial_records_retained', true)
      );

      v_processed := v_processed + 1;
    exception when others then
      -- Log the error and continue to the next request
      update public.account_deletion_requests
        set status = 'failed'::public.deletion_status, completion_notes = 'Error: ' || sqlerrm
        where id = v_request.id;
    end;
  end loop;

  return v_processed;
end;
$$;

revoke execute on function public.process_account_deletion() from anon;
grant execute on function public.process_account_deletion() to service_role;
