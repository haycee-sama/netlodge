-- ===========================================================================
-- NetLodge Migration 0069: Two-Person Payout Approval (Milestone 7)
-- ===========================================================================
-- Implements the approved ₦1,000,000 dual-approval threshold (BD-11).
--
-- Changes to approve_payout():
--   - Reads security.dual_approval_threshold_kobo from platform_settings
--   - If payout.net_kobo >= threshold: requires TWO distinct approvals
--     * First approval: sets approved_by, keeps status='scheduled'
--     * Second approval: sets approved_by_2, transitions to 'in_flight'
--     * Second approver must differ from first approver
--   - If payout.net_kobo < threshold: single approval sufficient
--     * Sets approved_by, transitions to 'in_flight'
--   - Self-approval prevented: caller cannot approve own landlord payout
--   - Conflict of interest: caller cannot be the landlord
--   - Returns structured result: 'first_approval_given' / 'approved' / 'already_approved'
--
-- Changes to reject_payout():
--   - Same logic but with record_audit (already uses it from migration 0062)
--   - Verified — no changes needed
--
-- The payouts table already has approved_by_2 and approved_at_2 columns
-- (added in migration 0063). No new columns needed.
--
-- PAYOUTS_ENABLED remains disabled. Approval does NOT execute a transfer.
-- ===========================================================================

-- ===========================================================================
-- 1. Recreate approve_payout with dual approval logic
-- ===========================================================================

drop function if exists public.approve_payout(uuid, text) cascade;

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
begin
  -- ---------- Authentication ----------
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- ---------- Authorization ----------
  select array_agg(role) into v_user_roles
  from public.user_roles where user_id = v_user;

  if not (v_user_roles ? 'finance_admin' or v_user_roles ? 'super_admin') then
    raise exception 'Not authorized: requires finance_admin or super_admin role'
      using errcode = '42501';
  end if;

  -- ---------- Load payout (FOR UPDATE — serializes concurrent approvals) ----------
  select * into v_payout from public.payouts where id = p_payout_id for update;
  if not found then
    raise exception 'Payout not found' using errcode = 'P0002';
  end if;

  -- ---------- State validation ----------
  if v_payout.status not in ('scheduled', 'on_hold') then
    raise exception 'Payout is not in an approval-eligible status (current: %)', v_payout.status
      using errcode = 'P0003';
  end if;

  -- ---------- Conflict of interest ----------
  -- Caller cannot be the landlord receiving this payout
  if v_payout.landlord_id = v_user then
    raise exception 'Conflict of interest: you cannot approve a payout to yourself'
      using errcode = '42501';
  end if;

  -- ---------- Read threshold ----------
  select cast(value as bigint) into v_threshold
  from public.platform_settings
  where key = 'security.dual_approval_threshold_kobo';
  if v_threshold is null then
    v_threshold := 100000000; -- ₦1,000,000 default
  end if;

  -- Determine if dual approval is required
  v_requires_dual := v_payout.net_kobo >= v_threshold;

  -- ---------- Resolve actor email for audit ----------
  select email into v_email from public.profiles where id = v_user;
  if v_email is null then v_email := coalesce(p_actor_email, 'unknown@netlodge.test'); end if;

  -- ---------- Approval logic ----------

  if v_requires_dual then
    -- ===== DUAL APPROVAL REQUIRED (payout >= ₦1,000,000) =====

    if v_payout.approved_by is null then
      -- First approval
      -- Self-approval check: the first approver can be anyone authorized
      -- (the payout was system-created, there's no human "requester")
      update public.payouts
        set approved_by = v_user, approved_at = now()
        where id = p_payout_id;

      perform public.record_audit(
        p_actor_id := v_user, p_actor_email := v_email,
        p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
        p_category := 'payout'::public.audit_category,
        p_action := 'payout.first_approval',
        p_resource_type := 'payout',
        p_resource_id := p_payout_id::text,
        p_summary := 'First approval given for payout ₦' || (v_payout.net_kobo / 100)::text ||
                     ' (≥ ₦1,000,000 threshold — second approval required)',
        p_severity := 'warning'::public.audit_severity,
        p_after_data := jsonb_build_object('approved_by', v_user, 'approved_at', now(),
          'requires_second_approval', true, 'net_kobo', v_payout.net_kobo)
      );

      return 'first_approval_given';

    elsif v_payout.approved_by_2 is null then
      -- Second approval — must be a DIFFERENT person from the first approver
      if v_user = v_payout.approved_by then
        raise exception 'You already gave the first approval. A DIFFERENT administrator must give the second approval.'
          using errcode = '42501';
      end if;

      -- Set second approval and transition to in_flight
      update public.payouts
        set approved_by_2 = v_user, approved_at_2 = now(),
            status = 'in_flight'::public.payout_status
        where id = p_payout_id;

      perform public.record_audit(
        p_actor_id := v_user, p_actor_email := v_email,
        p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
        p_category := 'payout'::public.audit_category,
        p_action := 'payout.second_approval',
        p_resource_type := 'payout',
        p_resource_id := p_payout_id::text,
        p_summary := 'Second approval given for payout ₦' || (v_payout.net_kobo / 100)::text ||
                     '. Payout is now fully approved (dual approval complete).',
        p_severity := 'critical'::public.audit_severity,
        p_after_data := jsonb_build_object('approved_by_2', v_user, 'approved_at_2', now(),
          'status', 'in_flight', 'first_approver', v_payout.approved_by)
      );

      return 'approved';

    else
      -- Both approvals already given
      return 'already_approved';
    end if;

  else
    -- ===== SINGLE APPROVAL (payout < ₦1,000,000) =====

    if v_payout.approved_by is not null then
      return 'already_approved';
    end if;

    -- Single approval — transition directly to in_flight
    update public.payouts
      set approved_by = v_user, approved_at = now(),
          status = 'in_flight'::public.payout_status
      where id = p_payout_id;

    perform public.record_audit(
      p_actor_id := v_user, p_actor_email := v_email,
      p_actor_role := case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
      p_category := 'payout'::public.audit_category,
      p_action := 'payout.approved',
      p_resource_type := 'payout',
      p_resource_id := p_payout_id::text,
      p_summary := 'Payout approved (single approval — below ₦1,000,000 threshold). Amount: ₦' || (v_payout.net_kobo / 100)::text,
      p_severity := 'info'::public.audit_severity,
      p_after_data := jsonb_build_object('approved_by', v_user, 'status', 'in_flight', 'net_kobo', v_payout.net_kobo)
    );

    return 'approved';
  end if;
end;
$$;

do $$ begin
  grant execute on function public.approve_payout(uuid, text) to authenticated, service_role;
exception when duplicate_object then null; end $$;

comment on function public.approve_payout(uuid, text) is
  'Milestone 7: Two-person payout approval. Payouts ≥ ₦1,000,000 require two distinct finance_admin/super_admin approvals. First approval sets approved_by (status stays scheduled). Second approval sets approved_by_2 and transitions to in_flight. Below threshold: single approval. Self-approval and conflict of interest prevented.';

-- ===========================================================================
-- 2. Add approval invalidation trigger
-- ===========================================================================
-- If a payout's material fields (net_kobo, landlord_id, bank_account_masked)
-- change after approval, the approvals must be invalidated.
-- This prevents a modified payout from being executed under stale approvals.

create or replace function public.invalidate_payout_approvals_on_change()
returns trigger language plpgsql as $$
begin
  -- Only invalidate if the payout was already approved or partially approved
  if old.approved_by is not null then
    -- Check if material fields changed
    if new.net_kobo is distinct from old.net_kobo
       or new.landlord_id is distinct from old.landlord_id
       or new.bank_account_masked is distinct from old.bank_account_masked
       or new.gross_kobo is distinct from old.gross_kobo
       or new.platform_fee_kobo is distinct from old.platform_fee_kobo then

      -- Reset approvals
      new.approved_by := null;
      new.approved_at := null;
      new.approved_by_2 := null;
      new.approved_at_2 := null;

      -- Reset status to scheduled (needs re-approval)
      if new.status = 'in_flight' then
        new.status := 'scheduled'::public.payout_status;
      end if;

      -- Audit the invalidation
      perform public.record_audit(
        p_actor_id := null,
        p_actor_email := 'system@netlodge.test',
        p_actor_role := 'super_admin'::public.user_role,
        p_category := 'payout'::public.audit_category,
        p_action := 'payout.approval_invalidated',
        p_resource_type := 'payout',
        p_resource_id := new.id::text,
        p_summary := 'Payout approvals invalidated due to material field change. Re-approval required.',
        p_severity := 'critical'::public.audit_severity,
        p_before_data := jsonb_build_object('net_kobo', old.net_kobo, 'landlord_id', old.landlord_id,
          'approved_by', old.approved_by, 'approved_by_2', old.approved_by_2),
        p_after_data := jsonb_build_object('net_kobo', new.net_kobo, 'landlord_id', new.landlord_id,
          'approved_by', null, 'approved_by_2', null, 'status', new.status)
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_invalidate_payout_approvals on public.payouts;
create trigger trg_invalidate_payout_approvals
  before update on public.payouts
  for each row execute function public.invalidate_payout_approvals_on_change();

-- ===========================================================================
-- 3. Add a helper function to check payout approval status
-- ===========================================================================

create or replace function public.get_payout_approval_status(
  p_payout_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout public.payouts;
  v_threshold bigint;
  v_requires_dual boolean;
  v_first_approver_email text;
  v_second_approver_email text;
begin
  select * into v_payout from public.payouts where id = p_payout_id;
  if not found then return jsonb_build_object('error', 'Payout not found'); end if;

  select cast(value as bigint) into v_threshold
  from public.platform_settings where key = 'security.dual_approval_threshold_kobo';
  if v_threshold is null then v_threshold := 100000000; end if;

  v_requires_dual := v_payout.net_kobo >= v_threshold;

  if v_payout.approved_by is not null then
    select email into v_first_approver_email from public.profiles where id = v_payout.approved_by;
  end if;
  if v_payout.approved_by_2 is not null then
    select email into v_second_approver_email from public.profiles where id = v_payout.approved_by_2;
  end if;

  return jsonb_build_object(
    'payout_id', p_payout_id,
    'net_kobo', v_payout.net_kobo,
    'requires_dual_approval', v_requires_dual,
    'threshold_kobo', v_threshold,
    'first_approval_given', v_payout.approved_by is not null,
    'first_approver', v_first_approver_email,
    'second_approval_given', v_payout.approved_by_2 is not null,
    'second_approver', v_second_approver_email,
    'fully_approved', v_payout.status in ('in_flight', 'settled'),
    'status', v_payout.status::text,
    'can_be_executed', v_payout.status = 'in_flight' and v_payout.approved_by is not null
                       and (not v_requires_dual or v_payout.approved_by_2 is not null)
  );
end;
$$;

revoke execute on function public.get_payout_approval_status(uuid) from anon;
grant execute on function public.get_payout_approval_status(uuid) to authenticated, service_role;
