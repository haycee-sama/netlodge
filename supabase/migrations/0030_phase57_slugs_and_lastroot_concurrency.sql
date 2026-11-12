-- ===========================================================================
-- NetLodge — Migration 0030: Phase 5.7 public-discovery infrastructure
-- ===========================================================================
-- Two concerns combined into one migration because both are required for
-- Phase 5.7 to ship safely:
--
--   A. Public-discovery URL stability (slug columns)
--      The legacy public website uses /properties/[slug] and /universities/[slug]
--      URLs. The new schema has no slug column on either table. Adding nullable
--      slug columns with unique partial indexes is the smallest safe way to
--      preserve existing URLs without renaming routes or breaking inbound links.
--      Properties without a slug are simply not reachable via the slug URL
--      (404); they remain reachable by ID through internal/admin paths.
--
--   B. Phase 5.6 carry-forward: last-root-admin protection under concurrency
--      revoke_role() reads v_active_root_count with a plain SELECT, then
--      raises if count <= 1. Under READ COMMITTED, two concurrent
--      revoke_role() calls targeting different root_admin holders both see
--      count=2 at decision time, both UPDATEs commit, and the system ends
--      with zero active root_admins — defeating the break-glass protection.
--      Fix: lock all active root_admin rows with SELECT ... FOR UPDATE before
--      the count decision. This serializes concurrent root_admin revocations
--      so the second transaction's count reflects the first transaction's
--      committed UPDATE. Plain SELECTs (readers) are NOT blocked.
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- A. Slug columns + unique partial indexes
-- ---------------------------------------------------------------------------
alter table public.properties
  add column if not exists slug text;

alter table public.universities
  add column if not exists slug text;

-- Unique where NOT NULL: multiple NULL slugs allowed (properties/universities
-- created without a slug don't conflict). When a slug IS set, it must be unique.
create unique index if not exists properties_slug_unique_idx
  on public.properties (slug)
  where slug is not null;

create unique index if not exists universities_slug_unique_idx
  on public.universities (slug)
  where slug is not null;

-- Helpful for catalogue listing order
create index if not exists properties_slug_idx
  on public.properties (slug)
  where slug is not null;

create index if not exists universities_slug_idx
  on public.universities (slug)
  where slug is not null;

-- ---------------------------------------------------------------------------
-- B. Phase 5.6 carry-forward: harden revoke_role() against concurrent last-root removal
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
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;
  if p_target_user = v_actor then
    raise exception 'Cannot revoke your own role';
  end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.revoke_root') then
      raise exception 'Missing permission: admin.roles.revoke_root';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.revoke') then
      raise exception 'Missing permission: admin.roles.revoke';
    end if;
  end if;

  select id into v_assignment
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_assignment is null then
    raise exception 'No active assignment to revoke';
  end if;

  if v_role.name = 'root_admin' then
    -- Carry-forward concurrency fix (Phase 5.6 §14.B):
    -- Lock ALL active root_admin rows for the duration of this transaction.
    -- Concurrent revoke_role() calls targeting root_admin will block on the
    -- row lock until this transaction commits, then see the updated state
    -- (one fewer active root_admin). This makes the count check atomic with
    -- respect to other concurrent root_admin revocations.
    --
    -- Plain SELECT readers (e.g. admin catalogues) are NOT blocked — only
    -- other SELECT ... FOR UPDATE, UPDATE, or DELETE on the same rows.
    -- READ COMMITTED isolation (Supabase default) guarantees the second
    -- transaction's count reflects the first's committed UPDATE.
    perform 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where r.name = 'root_admin' and ur.status = 'active'
    for update;

    select count(*) into v_active_root_count
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where r.name = 'root_admin' and ur.status = 'active';
    if v_active_root_count <= 1 then
      raise exception 'Cannot remove the last active root_admin (break-glass protection)';
    end if;
  end if;

  update public.user_roles
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = v_actor,
      updated_at = now()
  where id = v_assignment;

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

-- EXECUTE grants preserved by CREATE OR REPLACE; re-grant defensively.
grant execute on function public.revoke_role(uuid, text, text) to authenticated;
revoke execute on function public.revoke_role(uuid, text, text) from anon, public;
grant execute on function public.revoke_role(uuid, text, text) to service_role;
