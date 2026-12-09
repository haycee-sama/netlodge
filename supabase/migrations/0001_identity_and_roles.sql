-- ===========================================================================
-- NetLodge — Migration 0001: Identity, Roles & Permissions Foundation
-- ===========================================================================
-- Establishes the core identity + RBAC/PBAC foundation:
--   profiles, roles, permissions, role_permissions, user_roles,
--   user_permissions, user_status_history.
--
-- Design principles (per approved architecture):
--   - One identity (profiles) linked 1:1 to Supabase Auth (auth.users).
--   - Multiple roles per user via user_roles (a user may be student + referrer,
--     landlord + referrer, etc.).
--   - Referrer is a CAPABILITY (referral tables, migration 0008), NOT a role.
--   - Account status is separate from role assignment: a suspended user cannot
--     regain access just because a role assignment still exists.
--   - Verification status is separate from role assignment and lives on the
--     role-specific profile tables (student/landlord/agent) — having a role
--     does NOT mean the user is verified.
--   - Administrative authority is NEVER stored in user-editable profile
--     metadata; it lives in protected role/permission tables only.
--
-- All UUID PKs default to extensions.uuid_generate_v4().
-- All timestamps are timestamptz (UTC), default now().
-- ===========================================================================

-- Shared updated_at trigger function ----------------------------------------
-- citext for case-insensitive email uniqueness.
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA extensions;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Enums ---------------------------------------------------------------------
create type public.account_status as enum
  ('pending_verification','active','suspended','deactivated','banned');

create type public.role_assignment_status as enum
  ('pending','active','revoked');

-- profiles ------------------------------------------------------------------
-- General user profile. Auth credentials live in Supabase Auth (auth.users);
-- this table holds application identity. NOT for administrative authority.
create table public.profiles (
  id               uuid primary key default extensions.uuid_generate_v4(),
  auth_user_id     uuid not null unique,
  first_name       text,
  last_name        text,
  email            extensions.citext not null unique,
  phone            text,
  avatar_url       text,
  account_status   public.account_status not null default 'pending_verification',
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint profiles_auth_user_fk foreign key (auth_user_id)
    references auth.users (id) on delete cascade
);
create index profiles_account_status_idx on public.profiles (account_status);
create index profiles_email_idx on public.profiles (email);
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- roles ---------------------------------------------------------------------
create table public.roles (
  id                uuid primary key default extensions.uuid_generate_v4(),
  name              text not null unique,
  display_name      text not null,
  description       text,
  is_administrative boolean not null default false,
  -- root_admin must never be assignable via a normal user-facing API
  is_assignable_via_api boolean not null default false,
  created_at        timestamptz not null default now()
);

-- permissions ---------------------------------------------------------------
create table public.permissions (
  id          uuid primary key default extensions.uuid_generate_v4(),
  code        text not null unique,
  description text,
  category    text not null,
  created_at  timestamptz not null default now()
);
create index permissions_category_idx on public.permissions (category);
create index permissions_code_idx on public.permissions (code);

-- role_permissions ----------------------------------------------------------
create table public.role_permissions (
  role_id       uuid not null references public.roles (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (role_id, permission_id)
);

-- user_roles ----------------------------------------------------------------
-- A user may hold multiple active roles. Referrer is NOT a role here — it is a
-- capability modelled in migration 0008.
create table public.user_roles (
  id          uuid primary key default extensions.uuid_generate_v4(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role_id     uuid not null references public.roles (id) on delete restrict,
  status      public.role_assignment_status not null default 'pending',
  assigned_by uuid references public.profiles (id) on delete set null,
  assigned_at timestamptz not null default now(),
  expires_at  timestamptz,
  revoked_at  timestamptz,
  revoked_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- A user may have at most one active assignment of a given role.
create unique index user_roles_one_active_per_role_idx
  on public.user_roles (user_id, role_id)
  where status = 'active';
create index user_roles_user_idx on public.user_roles (user_id);
create index user_roles_role_idx on public.user_roles (role_id);
create index user_roles_status_idx on public.user_roles (status);
create trigger user_roles_set_updated_at before update on public.user_roles
  for each row execute function public.set_updated_at();

-- user_permissions ----------------------------------------------------------
-- Explicit per-user permission grants/denials ON TOP of role permissions.
-- Used sparingly (justified overrides). Not the primary authorization path.
create table public.user_permissions (
  id            uuid primary key default extensions.uuid_generate_v4(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  granted       boolean not null default true,
  granted_by    uuid references public.profiles (id) on delete set null,
  granted_at    timestamptz not null default now(),
  reason        text,
  unique (user_id, permission_id)
);

-- user_status_history -------------------------------------------------------
-- Append-only account-status transition log. Suspension/reinstatement audit.
create table public.user_status_history (
  id              uuid primary key default extensions.uuid_generate_v4(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  previous_status public.account_status,
  new_status      public.account_status not null,
  changed_by      uuid references public.profiles (id) on delete set null,
  reason          text,
  changed_at      timestamptz not null default now()
);
create index user_status_history_user_idx on public.user_status_history (user_id);
