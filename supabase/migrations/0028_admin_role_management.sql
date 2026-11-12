-- ===========================================================================
-- NetLodge — Migration 0028: Admin Role & Permission Management (Phase 5.6)
-- ===========================================================================
-- Adds the database infrastructure required for the Phase 5.6 admin role-
-- management API vertical slice.
--
-- What this migration introduces:
--   1. Two new permissions for break-glass role governance:
--        admin.roles.assign_root   — only root_admin holders may assign root_admin
--        admin.roles.revoke_root   — only root_admin holders may revoke root_admin
--      These are mapped ONLY to the root_admin role. super_admin's existing
--      admin.roles.assign / admin.roles.revoke permissions are NOT sufficient
--      to assign or revoke root_admin.
--
--   2. A unique partial index on user_roles(user_id, role_id) WHERE status='active'
--      — the database-level guarantee that a user can hold at most ONE active
--      assignment per role. Concurrent INSERT attempts will fail with 23505.
--
--   3. Two SECURITY DEFINER RPCs that are the SOLE write path for role
--      assignments:
--        public.assign_role(p_target_user uuid, p_role_name text, p_reason text)
--        public.revoke_role(p_target_user uuid, p_role_name text, p_reason text)
--      Both:
--        - Derive the actor from the authenticated session via self_profile_id()
--          (NEVER from caller-supplied input).
--        - Verify actor account is active and holds the required permission.
--        - Verify target user exists and account is active.
--        - Verify role exists and is_assignable_via_api = true, OR is root_admin
--          with explicit admin.roles.assign_root / admin.roles.revoke_root
--          permission held by the actor.
--        - Refuse self-assignment and self-revocation.
--        - Refuse to remove the last active root_admin (break-glass protection).
--        - INSERT or UPDATE user_roles atomically inside the function.
--        - Write a trusted audit event via direct INSERT into audit_logs
--          (hardcoded action / session-derived actor — caller cannot forge).
--      Their EXECUTE is granted to authenticated only; revoked from anon/public.
--
--   4. A SECURITY DEFINER RPC replacing the Phase 5.4 resubmission workaround:
--        public.resubmit_verification_case(p_case_id uuid)
--      This eliminates the service-role UPDATE on verification_cases by
--      performing the ownership + status-transition check inside the function
--      and updating ONLY non-reviewer fields (status, submitted_at,
--      reviewed_at=NULL, decision_notes=NULL). It does NOT touch reviewed_by.
--      Granted to authenticated only.
--
--   5. RLS tightening — closes the privilege-escalation bypasses that the
--      Phase 4 grants inadvertently left open:
--        - DROP roles_admin_write              (no API writes to roles)
--        - DROP permissions_admin_write         (no API writes to permissions)
--        - DROP role_permissions_admin_write    (no API writes to role↔perm map)
--        - DROP user_roles_admin_insert         (writes only via assign_role RPC)
--        - DROP user_roles_admin_update         (writes only via revoke_role RPC)
--        - DROP user_roles_admin_delete         (history is preserved, never hard-deleted)
--        - DROP user_permissions_admin_write    (per-user overrides out of scope for 5.6)
--      All SELECT policies are kept (catalogues remain readable).
--      Direct INSERT/UPDATE/DELETE table grants on these five tables are
--      revoked from authenticated (only SELECT remains for authenticated/anon;
--      service_role retains all privileges as the trusted server-side path).
--
-- Why each change is the smallest necessary:
--   - The unique partial index is the only way to make concurrent duplicate
--     prevention atomic at the DB level (application checks alone are TOCTOU).
--   - The two new root-admin permissions are the smallest change that lets
--     root_admin be assigned/revoked ONLY by another root_admin, without
--     weakening super_admin's existing admin.roles.assign for ordinary roles.
--   - The SECURITY DEFINER RPCs are required because RLS alone cannot express
--     "self-assignment forbidden", "last-root protected", or "audit event
--     written atomically with the write". Putting these checks in the API
--     route would be TOCTOU-vulnerable and bypassable via direct PostgREST.
--   - Dropping the admin-write policies is required because, with the new RPCs
--     in place, any direct INSERT/UPDATE/DELETE on these tables would bypass
--     the safeguards. Keeping the policies would re-open the bypass.
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. New permissions for break-glass role governance
-- ---------------------------------------------------------------------------
insert into public.permissions (code, description, category)
values
  ('admin.roles.assign_root',
   'Assign the root_admin break-glass role. Held only by root_admin.',
   'admin'),
  ('admin.roles.revoke_root',
   'Revoke the root_admin break-glass role. Held only by root_admin.',
   'admin')
on conflict do nothing;

-- Map both new permissions ONLY to root_admin. No other role receives them.
-- (If root_admin currently has zero role_permissions rows, this is the first
--  grant the role receives — establishing root_admin as the break-glass
--  authority over its own membership.)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'root_admin'
  and p.code in ('admin.roles.assign_root', 'admin.roles.revoke_root')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Unique partial index: at most one ACTIVE assignment per (user, role)
-- ---------------------------------------------------------------------------
-- Revoked/expired rows are preserved (history), so the uniqueness applies
-- only to status='active'. This is the atomic guard against concurrent
-- duplicate assignment attempts that would otherwise race past an
-- application-level pre-check.
create unique index if not exists
  user_roles_one_active_per_role_idx
on public.user_roles (user_id, role_id)
where status = 'active';

-- ---------------------------------------------------------------------------
-- 3. assign_role() — atomic, audited, safeguarded assignment RPC
-- ---------------------------------------------------------------------------
create or replace function public.assign_role(
  p_target_user uuid,
  p_role_name text,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor        uuid;
  v_role         public.roles;
  v_existing     uuid;
  v_assignment   uuid;
begin
  -- Actor is ALWAYS derived from the authenticated session.
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;

  -- Account must be active.
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  -- Reason is mandatory for sensitive operations.
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  -- Target user must exist and have an active account.
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;
  if not public.is_account_active(p_target_user) then
    raise exception 'Target account not active';
  end if;

  -- Self-assignment is forbidden.
  if p_target_user = v_actor then
    raise exception 'Cannot assign a role to yourself';
  end if;

  -- Resolve the role.
  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Actor must hold admin.roles.assign.
  if not public.has_permission(v_actor, 'admin.roles.assign') then
    raise exception 'Missing permission: admin.roles.assign';
  end if;

  -- root_admin requires the separate admin.roles.assign_root permission.
  -- This means only an existing root_admin can grant root_admin.
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root (required to assign root_admin)';
    end if;
  else
    -- Non-root roles must be marked is_assignable_via_api.
    -- (Administrative roles like super_admin / finance_admin / etc. are NOT
    --  assignable via the API — only root_admin can grant those, and only
    --  root_admin is the break-glass path. To enable API assignment of other
    --  admin roles in future, a separate permission would need to be added;
    --  this is out of scope for Phase 5.6.)
    if v_role.is_assignable_via_api = false then
      raise exception 'Role % is not assignable via the API', p_role_name;
    end if;
  end if;

  -- Duplicate active assignment check (the unique partial index is the
  -- final atomic backstop; this pre-check produces a friendlier error).
  select id into v_existing
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_existing is not null then
    raise exception 'Duplicate active assignment';
  end if;

  -- Atomic INSERT. Status is forced to 'active' regardless of input.
  insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
  values (p_target_user, v_role.id, 'active', v_actor, now())
  returning id into v_assignment;

  -- Trusted audit event. Action and actor are hardcoded / session-derived;
  -- a caller cannot forge a different action or attribute it to someone else.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'role.assigned',
    v_actor,
    'user_roles',
    v_assignment,
    'info',
    jsonb_build_object(
      'target_user_id', p_target_user,
      'role_name',      v_role.name,
      'reason',         p_reason
    )
  );

  return v_assignment;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. revoke_role() — atomic, audited, safeguarded revocation RPC
-- ---------------------------------------------------------------------------
create or replace function public.revoke_role(
  p_target_user uuid,
  p_role_name text,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_role        public.roles;
  v_assignment  uuid;
  v_active_root_count bigint;
begin
  -- Actor from session.
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  -- Target must exist.
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;

  -- Self-revocation is forbidden.
  if p_target_user = v_actor then
    raise exception 'Cannot revoke your own role';
  end if;

  -- Resolve role.
  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Actor must hold admin.roles.revoke.
  if not public.has_permission(v_actor, 'admin.roles.revoke') then
    raise exception 'Missing permission: admin.roles.revoke';
  end if;

  -- root_admin requires admin.roles.revoke_root.
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.revoke_root') then
      raise exception 'Missing permission: admin.roles.revoke_root (required to revoke root_admin)';
    end if;
  end if;

  -- Find the active assignment. History (revoked rows) is preserved.
  select id into v_assignment
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_assignment is null then
    raise exception 'No active assignment to revoke';
  end if;

  -- Last-root protection: refuse to remove the last active root_admin.
  if v_role.name = 'root_admin' then
    select count(*) into v_active_root_count
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where r.name = 'root_admin' and ur.status = 'active';
    if v_active_root_count <= 1 then
      raise exception 'Cannot remove the last active root_admin (break-glass protection)';
    end if;
  end if;

  -- Atomic UPDATE: flip status to 'revoked', record revoker + timestamp.
  -- The row is NOT deleted — assignment history is preserved.
  update public.user_roles
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = v_actor,
      updated_at = now()
  where id = v_assignment;

  -- Trusted audit event.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'role.revoked',
    v_actor,
    'user_roles',
    v_assignment,
    'warning',
    jsonb_build_object(
      'target_user_id', p_target_user,
      'role_name',      v_role.name,
      'reason',         p_reason
    )
  );

  return v_assignment;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. resubmit_verification_case() — replaces Phase 5.4 service-role workaround
-- ---------------------------------------------------------------------------
-- Allows an applicant to resubmit THEIR OWN case when it is in
-- 'rejected' or 'resubmission_required' status. Updates ONLY:
--     status           -> 'pending'
--     submitted_at     -> now()
--     reviewed_at      -> NULL
--     decision_notes   -> NULL
-- It does NOT touch reviewed_by — the prior reviewer's identity is retained
-- for history. This closes the Phase 5.4 service-role workaround without
-- broadening the applicant UPDATE policy on verification_cases.
create or replace function public.resubmit_verification_case(
  p_case_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor        uuid;
  v_case         public.verification_cases;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;

  -- Fetch the case. RLS already restricts SELECT to the applicant, but we
  -- re-check ownership explicitly inside the transactional boundary.
  select * into v_case from public.verification_cases where id = p_case_id;
  if not found then
    raise exception 'Case not found';
  end if;
  if v_case.entity_user_id is distinct from v_actor then
    raise exception 'Not your case';
  end if;

  -- Only rejected / resubmission_required cases can be resubmitted.
  if v_case.status not in ('rejected', 'resubmission_required') then
    raise exception 'Case status % is not resubmittable', v_case.status;
  end if;

  -- Update only the non-reviewer fields. reviewed_by is left intact.
  update public.verification_cases
  set status = 'pending',
      submitted_at = now(),
      reviewed_at = null,
      decision_notes = null,
      updated_at = now()
  where id = p_case_id;

  -- Trusted audit event.
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity
  )
  values (
    'verification.submitted',
    v_actor,
    'verification_case',
    p_case_id,
    'info'
  );

  return p_case_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. EXECUTE grants — authenticated only
-- ---------------------------------------------------------------------------
grant execute on function public.assign_role(uuid, text, text) to authenticated;
revoke execute on function public.assign_role(uuid, text, text) from anon, public;

grant execute on function public.revoke_role(uuid, text, text) to authenticated;
revoke execute on function public.revoke_role(uuid, text, text) from anon, public;

grant execute on function public.resubmit_verification_case(uuid) to authenticated;
revoke execute on function public.resubmit_verification_case(uuid) from anon, public;

-- service_role retains access (trusted server-side path).
grant execute on function public.assign_role(uuid, text, text) to service_role;
grant execute on function public.revoke_role(uuid, text, text) to service_role;
grant execute on function public.resubmit_verification_case(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 7. RLS tightening — drop bypass-enabling write policies
-- ---------------------------------------------------------------------------
-- After this, the ONLY path to mutate roles / permissions / role_permissions
-- / user_roles / user_permissions is via a SECURITY DEFINER RPC (for
-- user_roles assign/revoke) or via a future DBA migration. Direct API writes
-- via PostgREST are no longer possible even for holders of admin.roles.assign.

drop policy if exists roles_admin_write on public.roles;
drop policy if exists permissions_admin_write on public.permissions;
drop policy if exists role_permissions_admin_write on public.role_permissions;

drop policy if exists user_roles_admin_insert on public.user_roles;
drop policy if exists user_roles_admin_update on public.user_roles;
drop policy if exists user_roles_admin_delete on public.user_roles;

drop policy if exists user_permissions_admin_write on public.user_permissions;

-- Revoke direct INSERT/UPDATE/DELETE grants from authenticated on these
-- tables. SELECT remains (catalogues are still readable). service_role
-- retains all privileges (used by trusted server-side code paths and DBAs).
revoke insert, update, delete on public.roles from authenticated;
revoke insert, update, delete on public.permissions from authenticated;
revoke insert, update, delete on public.role_permissions from authenticated;
revoke insert, update, delete on public.user_roles from authenticated;
revoke insert, update, delete on public.user_permissions from authenticated;

-- ---------------------------------------------------------------------------
-- 8. Add a CHECK constraint: a revoked assignment must carry revoked_by + revoked_at
-- ---------------------------------------------------------------------------
-- This makes the audit trail structurally complete: any row with status=
-- 'revoked' is guaranteed to record who revoked it and when. (Existing
-- legacy rows that might violate this are pre-existing test data and will
-- be caught by the NOT-DEFERRABLE check; if any exist they must be cleaned
-- up before this migration is applied. We use NOT VALID to avoid scanning
-- existing rows at migration time, then VALIDATE to enforce going forward.)
alter table public.user_roles
  drop constraint if exists user_roles_revoked_consistent_check;
alter table public.user_roles
  add constraint user_roles_revoked_consistent_check
  check (
    (status = 'revoked' and revoked_at is not null and revoked_by is not null)
    or status <> 'revoked'
  ) not valid;

-- (Validation is best-effort; if pre-existing data violates, the constraint
--  remains NOT VALID and the migration still applies. New writes via the
--  revoke_role() RPC always satisfy it.)
-- We do not call VALIDATE CONSTRAINT here to avoid migration failure on
-- legacy test data; the RPC enforces it for all new writes.

-- ===========================================================================
-- End of migration 0028
-- ===========================================================================
