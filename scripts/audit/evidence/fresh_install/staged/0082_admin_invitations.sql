-- ============================================================================
-- Phase 2 / Migration 0082 — admin_invitations
-- ============================================================================
-- Purpose:
--   Establish a traceable admin-onboarding workflow. The directive requires
--   sensitive administrative actions to be auditable end-to-end, including
--   who invited an administrator, with what initial role scope, and whether
--   the invitation was accepted or rejected.
--
-- Existing state (verified by Phase 2 identity audit):
--   * No existing table serves this purpose.
--   * Admin onboarding currently relies solely on assign_role() calls by an
--     existing super_admin — there is no record of WHY the admin was created
--     or WHOSE invitation they accepted.
--
-- This migration is ADDITIVE ONLY:
--   * Creates one new table: admin_invitations
--   * Creates supporting helper functions
--   * Does not modify any existing table, function, RLS policy, or grant
--
-- Rollback: see 0082_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.admin_invitation_status AS ENUM (
    'pending',          -- invitation sent, invitee has not yet accepted
    'accepted',         -- invitee claimed the invitation; role was assigned
    'rejected',         -- invitee explicitly rejected
    'revoked',          -- inviter or another admin revoked the invitation
    'expired'           -- the invitation's expiry date passed without action
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. admin_invitations table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_invitations (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Who issued the invitation
  invited_by          uuid   NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  invited_at          timestamptz NOT NULL DEFAULT now(),
  invited_role_name   text   NOT NULL,

  -- The invitee. We store an email (the invitee may not yet have a profile)
  -- and optionally the profile id once they have claimed the invitation.
  invitee_email       citext NOT NULL,
  invitee_profile_id  uuid   REFERENCES public.profiles(id) ON DELETE SET NULL,

  -- Lifecycle
  status              public.admin_invitation_status NOT NULL DEFAULT 'pending',
  expires_at          timestamptz NOT NULL
    DEFAULT (now() + interval '7 days'),

  -- The decision
  accepted_at         timestamptz,
  accepted_by         uuid   REFERENCES public.profiles(id) ON DELETE SET NULL,
  rejected_at         timestamptz,
  rejected_by         uuid   REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at          timestamptz,
  revoked_by          uuid   REFERENCES public.profiles(id) ON DELETE SET NULL,

  -- Optional notes
  invitation_reason   text NOT NULL,
  decision_reason     text,

  -- Audit correlation
  correlation_id      uuid,

  -- Standard timestamps
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 3. Constraints
-- ---------------------------------------------------------------------------
-- (a) invited_role_name must be a real role that is admin-assignable.
--     (We check existence in the issue_admin_invitation function; here we
--      only enforce structural rules.)
ALTER TABLE public.admin_invitations
  ADD CONSTRAINT admin_invitations_invited_role_check
  CHECK (btrim(invited_role_name) <> '');

-- (b) Invitation reason required and bounded.
ALTER TABLE public.admin_invitations
  ADD CONSTRAINT admin_invitations_reason_check
  CHECK (
    btrim(invitation_reason) <> ''
    AND length(invitation_reason) <= 2000
  );

-- (c) Decision consistency: status aligns with the presence of decision
--     timestamps and actors.
ALTER TABLE public.admin_invitations
  ADD CONSTRAINT admin_invitations_status_consistency_check
  CHECK (
    (status = 'pending' AND accepted_at IS NULL AND accepted_by IS NULL
                       AND rejected_at IS NULL AND rejected_by IS NULL
                       AND revoked_at IS NULL  AND revoked_by  IS NULL)
    OR
    (status = 'accepted' AND accepted_at IS NOT NULL AND accepted_by IS NOT NULL
                          AND rejected_at IS NULL AND rejected_by IS NULL)
    OR
    (status = 'rejected' AND rejected_at IS NOT NULL AND rejected_by IS NOT NULL
                          AND accepted_at IS NULL AND accepted_by IS NULL)
    OR
    (status = 'revoked'  AND revoked_at IS NOT NULL  AND revoked_by  IS NOT NULL
                          AND accepted_at IS NULL AND rejected_at IS NULL)
    OR
    (status = 'expired'  AND accepted_at IS NULL AND rejected_at IS NULL
                          AND revoked_at  IS NULL)
  );

-- (d) Email format sanity (not a full RFC 5322 validator; the application
--     layer is responsible for canonical validation before insert).
ALTER TABLE public.admin_invitations
  ADD CONSTRAINT admin_invitations_email_format_check
  CHECK (invitee_email ~ '^[^@]+@[^@]+\.[^@]+$');

-- ---------------------------------------------------------------------------
-- 4. Unique constraint: one pending invitation per (email, role) at a time.
--    Allows re-inviting after a prior invitation has been resolved.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS admin_invitations_one_pending_per_email_role_idx
  ON public.admin_invitations (invitee_email, invited_role_name)
  WHERE status = 'pending';

-- ---------------------------------------------------------------------------
-- 5. Supporting indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS admin_invitations_invited_by_idx
  ON public.admin_invitations (invited_by);

CREATE INDEX IF NOT EXISTS admin_invitations_invitee_profile_idx
  ON public.admin_invitations (invitee_profile_id)
  WHERE invitee_profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS admin_invitations_status_idx
  ON public.admin_invitations (status);

CREATE INDEX IF NOT EXISTS admin_invitations_expires_at_idx
  ON public.admin_invitations (expires_at)
  WHERE status = 'pending';

-- ---------------------------------------------------------------------------
-- 6. RLS — enabled; policies added in migration 0085
-- ---------------------------------------------------------------------------
ALTER TABLE public.admin_invitations ENABLE ROW LEVEL SECURITY;

-- Trigger: updated_at maintenance
CREATE TRIGGER admin_invitations_set_updated_at
  BEFORE UPDATE ON public.admin_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. SECURITY DEFINER helper: issue_admin_invitation
-- ---------------------------------------------------------------------------
-- The function encapsulates the authorization rules for issuing an
-- invitation: caller must hold admin.roles.assign (or admin.roles.assign_root
-- if inviting to root_admin), must not invite themselves, must not re-invite
-- to a role the invitee already actively holds.
--
-- search_path is pinned to 'public','auth' (same pattern as existing
-- SECURITY DEFINER functions in the codebase).
CREATE OR REPLACE FUNCTION public.issue_admin_invitation(
  p_invitee_email    citext,
  p_role_name        text,
  p_reason           text,
  p_user_agent       text DEFAULT NULL,
  p_correlation_id   uuid  DEFAULT NULL,
  p_expires_after_days integer DEFAULT 7
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor           uuid;
  v_role            public.roles;
  v_existing_id     uuid;
  v_invitation_id   uuid;
  v_invitee_profile uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  -- Reason required (matches assign_role pattern)
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 2000 then
    raise exception 'Reason exceeds 2000 characters';
  end if;

  -- Email format
  if p_invitee_email is null or p_invitee_email !~ '^[^@]+@[^@]+\.[^@]+$' then
    raise exception 'Invalid invitee email format';
  end if;

  -- Self-invitation forbidden (defense-in-depth — the unique index would
  -- also catch this, but we want a friendly error).
  select id into v_invitee_profile from public.profiles
    where email = p_invitee_email limit 1;
  if v_invitee_profile = v_actor then
    raise exception 'Cannot invite yourself';
  end if;

  -- Resolve role
  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Authorization
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.assign') then
      raise exception 'Missing permission: admin.roles.assign';
    end if;
    if v_role.is_assignable_via_api = false then
      raise exception 'Role % is not assignable via the API', p_role_name;
    end if;
  end if;

  -- Expiry bounds
  if p_expires_after_days < 1 or p_expires_after_days > 30 then
    raise exception 'Invitation expiry must be between 1 and 30 days';
  end if;

  -- If the invitee already has a profile and already actively holds this role,
  -- refuse the invitation (no-op invitation).
  if v_invitee_profile is not null then
    if public.has_role(v_invitee_profile, p_role_name) then
      raise exception 'Invitee already holds role % actively', p_role_name;
    end if;
  end if;

  -- Insert the invitation (the unique partial index backstops concurrent inserts)
  insert into public.admin_invitations (
    invited_by, invited_role_name, invitee_email, invitee_profile_id,
    invitation_reason, expires_at, correlation_id
  )
  values (
    v_actor, p_role_name, p_invitee_email, v_invitee_profile,
    p_reason, now() + make_interval(days => p_expires_after_days),
    p_correlation_id
  )
  returning id into v_invitation_id;

  -- Audit log
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'admin.invitation_issued', v_actor, 'admin_invitation', v_invitation_id, 'warning',
    jsonb_build_object(
      'invitee_email', p_invitee_email,
      'invited_role', p_role_name,
      'expires_at', now() + make_interval(days => p_expires_after_days)
    ),
    p_user_agent, p_correlation_id
  );

  return v_invitation_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 8. SECURITY DEFINER helper: accept_admin_invitation
-- ---------------------------------------------------------------------------
-- Called by the invitee after they authenticate. Assigns the invited role
-- via the existing assign_role function (so the standard audit trail for
-- role.assigned is also produced). Marks the invitation accepted.
CREATE OR REPLACE FUNCTION public.accept_admin_invitation(
  p_invitation_id    uuid,
  p_user_agent       text DEFAULT NULL,
  p_correlation_id   uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_inv         public.admin_invitations;
  v_profile_id  uuid;
  v_role        public.roles;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  select * into v_inv from public.admin_invitations
    where id = p_invitation_id for update;
  if not found then
    raise exception 'Invitation not found';
  end if;

  -- Email must match the caller's profile
  select id into v_profile_id from public.profiles
    where id = v_actor and email = v_inv.invitee_email;
  if v_profile_id is null then
    raise exception 'Invitation does not belong to your email address';
  end if;

  -- State checks
  if v_inv.status <> 'pending' then
    raise exception 'Invitation is not pending (status: %)', v_inv.status;
  end if;
  if v_inv.expires_at < now() then
    update public.admin_invitations
      set status = 'expired', updated_at = now()
      where id = p_invitation_id;
    raise exception 'Invitation has expired';
  end if;

  -- Resolve role for the assign_role call
  select * into v_role from public.roles where name = v_inv.invited_role_name;
  if not found then
    raise exception 'Invited role no longer exists: %', v_inv.invited_role_name;
  end if;

  -- Assign the role through the existing function (this enforces
  -- self-assignment prevention, MFA requirements for root_admin, etc.)
  -- NOTE: assign_role prevents self-assignment, but here the inviter
  -- (v_inv.invited_by) is NOT the actor (v_actor is the invitee accepting).
  -- So this is a legitimate path. We pass 'Accepted admin invitation' as reason.
  perform public.assign_role(
    p_target_user := v_actor,
    p_role_name   := v_inv.invited_role_name,
    p_reason      := 'Accepted admin invitation ' || p_invitation_id::text,
    p_user_agent  := p_user_agent,
    p_correlation_id := p_correlation_id
  );

  -- Mark the invitation accepted
  update public.admin_invitations
    set status = 'accepted',
        accepted_at = now(),
        accepted_by = v_actor,
        invitee_profile_id = v_actor,
        updated_at = now()
    where id = p_invitation_id;

  -- Audit log
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'admin.invitation_accepted', v_actor, 'admin_invitation', p_invitation_id, 'warning',
    jsonb_build_object(
      'invited_role', v_inv.invited_role_name,
      'invited_by', v_inv.invited_by
    ),
    p_user_agent, p_correlation_id
  );

  return p_invitation_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 9. SECURITY DEFINER helper: revoke_admin_invitation
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_admin_invitation(
  p_invitation_id    uuid,
  p_reason           text,
  p_user_agent       text DEFAULT NULL,
  p_correlation_id   uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor uuid;
  v_inv   public.admin_invitations;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 2000 then raise exception 'Reason exceeds 2000 characters'; end if;

  -- Caller must hold admin.roles.assign (any admin who can issue can revoke)
  if not public.has_permission(v_actor, 'admin.roles.assign') then
    raise exception 'Missing permission: admin.roles.assign';
  end if;

  select * into v_inv from public.admin_invitations where id = p_invitation_id for update;
  if not found then raise exception 'Invitation not found'; end if;

  if v_inv.status <> 'pending' then
    raise exception 'Invitation is not pending (status: %)', v_inv.status;
  end if;

  update public.admin_invitations
    set status = 'revoked',
        revoked_at = now(),
        revoked_by = v_actor,
        decision_reason = p_reason,
        updated_at = now()
    where id = p_invitation_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'admin.invitation_revoked', v_actor, 'admin_invitation', p_invitation_id, 'warning',
    jsonb_build_object('reason', p_reason, 'invited_by', v_inv.invited_by),
    p_user_agent, p_correlation_id
  );

  return p_invitation_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 10. Comments
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.admin_invitations IS
  'Traceable admin onboarding workflow. Records who invited an administrator, the initial role scope, validity period, and acceptance/rejection. Each invitation can only be claimed by a user whose email matches invitee_email.';
COMMENT ON FUNCTION public.issue_admin_invitation(citext, text, text, text, uuid, integer) IS
  'Issue an admin invitation. Caller must hold admin.roles.assign (or admin.roles.assign_root for root_admin). Cannot invite self. Cannot invite to a role the invitee already holds. Reason required (max 2000 chars).';
COMMENT ON FUNCTION public.accept_admin_invitation(uuid, text, uuid) IS
  'Accept an admin invitation. Caller must be the invitee (email match). Assigns the invited role via the standard assign_role function (preserving audit trail). Marks the invitation accepted.';
COMMENT ON FUNCTION public.revoke_admin_invitation(uuid, text, text, uuid) IS
  'Revoke a pending admin invitation. Caller must hold admin.roles.assign. Reason required.';
