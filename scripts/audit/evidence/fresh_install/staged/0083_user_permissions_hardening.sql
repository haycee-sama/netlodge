-- ============================================================================
-- Phase 2 / Migration 0083 — user_permissions hardening
-- ============================================================================
-- Purpose:
--   Bring user_permissions into symmetry with user_roles for audit-trail
--   completeness. Currently user_permissions has granted_by and granted_at
--   but no revocation columns — when a permission is revoked, the row is
--   deleted in-place, losing the audit history of when and by whom the
--   permission was revoked.
--
--   The directive requires:
--     * Role assignment and revocation must be controlled, authorized and
--       auditable.
--     * Preserve approval and rejection history.
--
-- Existing state (verified by Phase 2 identity audit):
--   user_permissions columns:
--     id, user_id, permission_id, granted (boolean), granted_by, granted_at,
--     reason
--   Unique constraint: (user_id, permission_id) — prevents duplicates
--   No revocation columns. Revocation is currently DELETE.
--
-- This migration is ADDITIVE ONLY:
--   * Adds four nullable columns to user_permissions
--   * Adds one check constraint for revocation consistency
--   * Does NOT change the unique constraint (it remains as-is)
--   * Does NOT change any existing column
--   * Does NOT modify any existing RLS policy, function, or grant
--
-- Rollback: see 0083_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Add revocation columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_permissions
  ADD COLUMN IF NOT EXISTS revoked_at   timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revocation_reason text;

-- ---------------------------------------------------------------------------
-- 2. Consistency constraint
-- ---------------------------------------------------------------------------
-- If revoked_at is set, revoked_by and revocation_reason must also be set
-- (and vice versa). A row with granted=false and revoked_at IS NULL is a
-- permission DENIAL — it is permanent until explicitly lifted (in which case
-- revoked_* is set to mark the revocation of the denial itself).
DO $$ BEGIN
  ALTER TABLE public.user_permissions
    ADD CONSTRAINT user_permissions_revocation_consistency_check
    CHECK (
      (revoked_at IS NULL AND revoked_by IS NULL)
      OR
      (revoked_at IS NOT NULL AND revoked_by IS NOT NULL
       AND revocation_reason IS NOT NULL AND btrim(revocation_reason) <> '')
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 3. Index for finding revoked permissions per user (audit queries)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS user_permissions_revoked_by_idx
  ON public.user_permissions (revoked_by)
  WHERE revoked_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS user_permissions_user_active_idx
  ON public.user_permissions (user_id, granted)
  WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- 4. SECURITY DEFINER helper: revoke_user_permission
-- ---------------------------------------------------------------------------
-- Symmetric to the existing grant flow. Caller must hold
-- admin.permissions.manage. Marks the row revoked (does NOT delete it,
-- preserving audit history). The existing unique constraint
-- (user_id, permission_id) means a revoked row blocks re-granting until
-- the revoked row is hard-deleted by an explicit data-retention job —
-- we accept this trade-off for audit completeness; the application can
-- offer "lift revocation" by clearing the revoked_* columns.
CREATE OR REPLACE FUNCTION public.revoke_user_permission(
  p_target_user_id    uuid,
  p_permission_code   text,
  p_reason            text,
  p_user_agent        text DEFAULT NULL,
  p_correlation_id    uuid  DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor       uuid;
  v_permission  public.permissions;
  v_up          public.user_permissions;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;

  -- Self-revocation forbidden (defense-in-depth; matches assign_role pattern)
  if p_target_user_id = v_actor then
    raise exception 'Cannot revoke your own permission';
  end if;

  if not public.has_permission(v_actor, 'admin.permissions.manage') then
    raise exception 'Missing permission: admin.permissions.manage';
  end if;

  select * into v_permission from public.permissions where code = p_permission_code;
  if not found then raise exception 'Permission not found: %', p_permission_code; end if;

  select * into v_up from public.user_permissions
    where user_id = p_target_user_id
      and permission_id = v_permission.id
    for update;
  if not found then raise exception 'No permission row to revoke'; end if;

  if v_up.revoked_at is not null then
    raise exception 'Permission already revoked at %', v_up.revoked_at;
  end if;

  update public.user_permissions
    set revoked_at = now(),
        revoked_by = v_actor,
        revocation_reason = p_reason
    where id = v_up.id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'permission.revoked', v_actor, 'user_permission', v_up.id, 'warning',
    jsonb_build_object('granted', v_up.granted, 'granted_by', v_up.granted_by),
    jsonb_build_object('reason', p_reason, 'revoked_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return v_up.id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Comment
-- ---------------------------------------------------------------------------
COMMENT ON COLUMN public.user_permissions.revoked_at IS
  'When this permission grant/denial was itself revoked (lifted). NULL means the grant/denial is currently in effect.';
COMMENT ON COLUMN public.user_permissions.revoked_by IS
  'The admin who revoked this permission grant/denial.';
COMMENT ON COLUMN public.user_permissions.revocation_reason IS
  'Reason for revoking the grant/denial. Required when revoked_at is set.';
COMMENT ON FUNCTION public.revoke_user_permission(uuid, text, text, text, uuid) IS
  'Revoke (lift) a user-level permission grant or denial. Caller must hold admin.permissions.manage. Cannot revoke your own permission. Marks the row revoked (does not delete) to preserve audit history.';
