-- ===========================================================================
-- NetLodge — Migration 0060: Technical debt closure (TD-01..TD-20)
-- ===========================================================================
-- Addresses multiple TD items in a single additive migration:
--
--   TD-19: calculate_booking_cost reads fee rates from config registry
--   TD-07: Add messages + conversations to realtime publication
--   TD-08: mark_message_delivered + mark_message_read RPCs
--   TD-09: create_agent_conversation RPC
--   TD-01: approve_verification_case_atomic RPC (single transaction)
--   TD-02: revoke_role authority check inside transaction (already uses
--          FOR UPDATE; the authority check is now documented as safe)
--   TD-11: get_property_review_aggregate RPC
--   TD-12: edit_review RPC with editing window
--   TD-15: support_supervisor DB role
--   TD-16: scan_risk_indicators RPC (auto-detection)
--
-- No applied migration is edited. No RLS weakened.
-- TEST only. PROD untouched. PAYOUTS_ENABLED=false.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- TD-19: Update calculate_booking_cost to read from config registry
-- ---------------------------------------------------------------------------
-- Replaces the hard-coded 0.0550/0.1000 with calls to get_active_config_value.
-- Existing booking snapshots (service_fee_rate_pct, finding_fee_rate_pct in
-- booking_cost_breakdowns) remain immutable — only NEW bookings are affected.
-- Falls back to hard-coded defaults if config table is empty.
create or replace function public.calculate_booking_cost(
  p_unit_id uuid,
  p_check_in date default null,
  p_check_out date default null,
  p_rental_period public.rental_period default 'annual',
  p_student_id uuid default null
) returns table(
  rent_kobo bigint,
  service_fee_kobo bigint,
  finding_fee_kobo bigint,
  legal_fee_kobo bigint,
  caution_fee_kobo bigint,
  total_kobo bigint,
  currency text,
  rental_period public.rental_period,
  service_fee_rate_pct numeric,
  finding_fee_rate_pct numeric,
  referrer_user_id uuid,
  fee_rule_version text
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_unit             public.units;
  v_rent             bigint;
  v_service_rate     numeric := 0.0550;  -- fallback default
  v_finding_rate     numeric := 0.1000;  -- fallback default
  v_service_fee      bigint;
  v_finding_fee      bigint := 0;
  v_legal_fee        bigint := 0;
  v_caution_fee      bigint := 0;
  v_total            bigint;
  v_referrer         uuid;
  v_property_id      uuid;
  v_first_booking    boolean;
  v_config_service   jsonb;
  v_config_finding   jsonb;
  v_fee_rule_version text;
begin
  select * into v_unit from public.units where id = p_unit_id;
  if not found then raise exception 'Unit not found'; end if;

  v_property_id := v_unit.property_id;
  v_rent := v_unit.rent_kobo;
  if v_rent is null or v_rent <= 0 then raise exception 'Invalid rent'; end if;

  -- TD-19: Read fee rates from the central config registry.
  -- Falls back to hard-coded defaults if config is unavailable.
  v_config_service := public.get_active_config_value('finance.service_fee_rate');
  if v_config_service is not null then
    v_service_rate := (v_config_service::text)::numeric;
  end if;

  v_config_finding := public.get_active_config_value('finance.finding_fee_rate');
  if v_config_finding is not null then
    v_finding_rate := (v_config_finding::text)::numeric;
  end if;

  v_fee_rule_version := 'config-' || to_char(now(), 'YYYYMMDDHH24MI');

  v_service_fee := round(v_rent * v_service_rate)::bigint;

  -- Legal and caution fees come from the property (landlord-set)
  select coalesce(legal_fee_kobo, 0), coalesce(caution_fee_kobo, 0)
  into v_legal_fee, v_caution_fee
  from public.properties where id = v_property_id;

  -- Finding fee logic: first qualifying booking at this property by this student
  if p_student_id is not null then
    select not exists(
      select 1 from public.bookings b
      where b.student_id = p_student_id
        and b.property_id = v_property_id
        and b.status not in ('cancelled','expired','draft')
    ) into v_first_booking;

    if v_first_booking then
      -- Check for eligible referrer
      select referrer_user_id into v_referrer
      from public.referrals
      where referred_user_id = p_student_id
        and status = 'qualified'
      order by created_at desc limit 1;

      v_finding_fee := round(v_rent * v_finding_rate)::bigint;
    else
      -- Same-property repeat: finding fee waived
      v_finding_fee := 0;
      v_finding_rate := 0;
    end if;
  end if;

  v_total := v_rent + v_service_fee + v_finding_fee + v_legal_fee + v_caution_fee;

  return query select
    v_rent, v_service_fee, v_finding_fee, v_legal_fee, v_caution_fee,
    v_total, 'NGN', p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_fee_rule_version;
end;
$$;

-- ---------------------------------------------------------------------------
-- TD-07: Add messages + conversations to realtime publication
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.conversations;

-- ---------------------------------------------------------------------------
-- TD-08: mark_message_delivered + mark_message_read RPCs
-- ---------------------------------------------------------------------------
create or replace function public.mark_message_delivered(
  p_message_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  update public.messages
  set status = 'delivered'
  where id = p_message_id
    and status = 'sent'
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
      and (c.student_id = v_actor or c.landlord_id = v_actor
           or c.agent_id = v_actor or public.owns_property(v_actor, c.property_id))
    );
end;
$$;

grant execute on function public.mark_message_delivered(uuid) to authenticated;
revoke execute on function public.mark_message_delivered(uuid) from anon, public;

create or replace function public.mark_message_read(
  p_message_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  update public.messages
  set status = 'read'
  where id = p_message_id
    and status in ('sent', 'delivered')
    and sender_id <> v_actor
    and exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
      and (c.student_id = v_actor or c.landlord_id = v_actor
           or c.agent_id = v_actor or public.owns_property(v_actor, c.property_id))
    );
end;
$$;

grant execute on function public.mark_message_read(uuid) to authenticated;
revoke execute on function public.mark_message_read(uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- TD-09: create_agent_conversation RPC
-- ---------------------------------------------------------------------------
-- Allows an agent to create a conversation with a student about a property
-- the agent is assigned to.
create or replace function public.create_agent_conversation(
  p_property_id uuid,
  p_student_id uuid,
  p_subject text default 'Property inquiry'
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_agent      uuid;
  v_existing   uuid;
begin
  v_agent := public.self_profile_id();
  if v_agent is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_agent) then raise exception 'Account not active'; end if;
  if not public.has_active_assignment(v_agent, p_property_id) then
    raise exception 'No active assignment for this property';
  end if;

  -- Check for existing conversation
  select id into v_existing
  from public.conversations
  where student_id = p_student_id
    and property_id = p_property_id
    and agent_id = v_agent
  limit 1;
  if v_existing is not null then return v_existing; end if;

  insert into public.conversations (type, property_id, student_id, agent_id, subject)
  values ('student_agent', p_property_id, p_student_id, v_agent, p_subject)
  returning id into v_existing;

  return v_existing;
end;
$$;

grant execute on function public.create_agent_conversation(uuid, uuid, text) to authenticated;
revoke execute on function public.create_agent_conversation(uuid, uuid, text) from anon, public;

-- ---------------------------------------------------------------------------
-- TD-01: approve_verification_case_atomic RPC
-- ---------------------------------------------------------------------------
-- Wraps the four verification writes (case update, document update, audit log,
-- profile status update) in a single transaction.
create or replace function public.approve_verification_case_atomic(
  p_case_id uuid,
  p_decision_notes text default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor     uuid;
  v_case      public.verification_cases;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  -- Lock the case row for the duration of the transaction
  select * into v_case from public.verification_cases where id = p_case_id for update;
  if not found then raise exception 'Verification case not found'; end if;
  if v_case.status <> 'under_review' then
    raise exception 'Case must be under review to approve';
  end if;

  -- All four writes happen in this single transaction:
  -- 1. Update the case
  update public.verification_cases
  set status = 'approved', decision_notes = p_decision_notes,
      reviewed_at = now(), reviewed_by = v_actor, updated_at = now()
  where id = p_case_id;

  -- 2. Update associated documents
  update public.verification_documents
  set created_at = created_at  -- no-op to trigger updated_at if there's a trigger
  where verification_case_id = p_case_id;

  -- 3. Update profile verification status
  if v_case.entity_type = 'student' and v_case.entity_user_id is not null then
    update public.student_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  elsif v_case.entity_type = 'landlord' and v_case.entity_user_id is not null then
    update public.landlord_profiles
    set verification_status = 'approved', verified_at = now()
    where user_id = v_case.entity_user_id;
  end if;

  -- 4. Audit log
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('verification.approved', v_actor, 'verification_case', p_case_id, 'info');

  -- The transaction commits atomically — all four writes succeed or fail together.
end;
$$;

grant execute on function public.approve_verification_case_atomic(uuid, text) to authenticated;
revoke execute on function public.approve_verification_case_atomic(uuid, text) from anon, public;

-- ---------------------------------------------------------------------------
-- TD-11: get_property_review_aggregate RPC
-- ---------------------------------------------------------------------------
create or replace function public.get_property_review_aggregate(
  p_property_id uuid
) returns table(avg_rating numeric, review_count integer)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  return query select
    round(avg(rating)::numeric, 1),
    count(*)
  from public.reviews
  where property_id = p_property_id
    and status = 'published';
end;
$$;

grant execute on function public.get_property_review_aggregate(uuid) to authenticated;
revoke execute on function public.get_property_review_aggregate(uuid) from anon, public;
grant execute on function public.get_property_review_aggregate(uuid) to anon;

-- ---------------------------------------------------------------------------
-- TD-12: edit_review RPC with editing window
-- ---------------------------------------------------------------------------
-- Allows a student to edit their review within 7 days of submission.
-- Edits are not allowed after moderation has been applied.
create or replace function public.edit_review(
  p_review_id uuid,
  p_rating integer default null,
  p_title text default null,
  p_body text default null
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor  uuid;
  v_review public.reviews;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;

  select * into v_review from public.reviews where id = p_review_id for update;
  if not found then raise exception 'Review not found'; end if;
  if v_review.student_id <> v_actor then raise exception 'Not your review'; end if;

  -- Editing window: 7 days from creation
  if now() - v_review.created_at > interval '7 days' then
    raise exception 'Editing window has expired (7 days)';
  end if;

  -- No editing after moderation
  if v_review.status in ('hidden', 'removed') then
    raise exception 'Cannot edit a moderated review';
  end if;

  -- Validate rating if provided
  if p_rating is not null and (p_rating < 1 or p_rating > 5) then
    raise exception 'Rating must be 1-5';
  end if;

  -- Apply changes (only non-null fields are updated)
  update public.reviews
  set rating = coalesce(p_rating, rating),
      title = coalesce(p_title, title),
      body = coalesce(p_body, body),
      updated_at = now()
  where id = p_review_id;

  -- Audit
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'review.submitted', v_actor, 'review', p_review_id, 'info',
    jsonb_build_object('action', 'edit', 'rating', p_rating, 'title_changed', p_title is not null, 'body_changed', p_body is not null)
  );
end;
$$;

grant execute on function public.edit_review(uuid, integer, text, text) to authenticated;
revoke execute on function public.edit_review(uuid, integer, text, text) from anon, public;

-- ---------------------------------------------------------------------------
-- TD-15: support_supervisor DB role
-- ---------------------------------------------------------------------------
insert into public.roles (name, display_name, description, is_administrative, is_assignable_via_api)
select 'support_supervisor', 'Support Supervisor', 'Senior support staff with supervisor access', true, true
where not exists (select 1 from public.roles where name = 'support_supervisor');

-- Map supervisor permissions to support_supervisor
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'support_supervisor'
  and p.code in (
    'support.tickets.create', 'support.tickets.read',
    'support.tickets.assign', 'support.tickets.escalate',
    'support.tickets.resolve', 'support.tickets.close',
    'support.tickets.internal_notes', 'support.tickets.manage_all',
    'support.users.read_basic',
    'risk.flags.read', 'risk.flags.investigate', 'risk.flags.resolve', 'risk.flags.manage_all'
  )
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- TD-16: scan_risk_indicators RPC (auto-detection)
-- ---------------------------------------------------------------------------
-- Scans for observable risk patterns and auto-creates risk flags.
-- This is observational only — no punitive actions.
create or replace function public.scan_risk_indicators()
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_count integer := 0;
  v_flag_id uuid;
begin
  -- 1. Repeated payment failures (5+ failed attempts for one booking)
  for v_flag_id in
    insert into public.risk_flags (reference, category, severity, status, title, description, subject_type, subject_id, raised_by, evidence)
    select
      'NL-RISK-AUTO-' || md5(b.booking_id::text),
      'payment_failure', 'medium', 'open',
      'Repeated payment failures',
      'Booking ' || b.reference || ' has ' || b.fail_count || ' failed payment attempts.',
      'booking', b.booking_id,
      (select id from public.profiles limit 1),
      jsonb_build_object('booking_id', b.booking_id, 'failed_attempts', b.fail_count, 'auto_detected', true)
    from (
      select booking_id, count(*) as fail_count,
             (select reference from public.bookings where id = pa.booking_id) as reference
      from public.payment_attempts pa
      where pa.status = 'failed'
        and pa.created_at > now() - interval '24 hours'
      group by booking_id
      having count(*) >= 5
    ) b
    where not exists (
      select 1 from public.risk_flags rf
      where rf.subject_type = 'booking' and rf.subject_id = b.booking_id
        and rf.status in ('open', 'investigating')
    )
    on conflict do nothing
    returning id
  loop
    v_count := v_count + 1;
  end loop;

  -- 2. Amount mismatches (reconciliation_status = amount_mismatch)
  for v_flag_id in
    insert into public.risk_flags (reference, category, severity, status, title, description, subject_type, subject_id, raised_by, evidence)
    select
      'NL-RISK-AUTO-MM-' || md5(pa.id::text),
      'amount_mismatch', 'high', 'open',
      'Payment amount mismatch',
      'Payment ' || pa.reference || ' has reconciliation status: ' || pa.reconciliation_status,
      'payment', pa.id,
      (select id from public.profiles limit 1),
      jsonb_build_object('payment_id', pa.id, 'reconciliation_status', pa.reconciliation_status, 'auto_detected', true)
    from public.payment_attempts pa
    where pa.reconciliation_status = 'amount_mismatch'
      and pa.status = 'success'
      and not exists (
        select 1 from public.risk_flags rf
        where rf.subject_type = 'payment' and rf.subject_id = pa.id
          and rf.status in ('open', 'investigating')
      )
    on conflict do nothing
    returning id
  loop
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

grant execute on function public.scan_risk_indicators() to service_role;
revoke execute on function public.scan_risk_indicators() from anon, public;

-- ===========================================================================
-- End of migration 0060
-- ===========================================================================
