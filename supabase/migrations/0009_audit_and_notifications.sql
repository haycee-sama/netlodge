-- ===========================================================================
-- NetLodge — Migration 0009: Audit Logging & Notification Foundation
-- ===========================================================================
-- Basic audit logging (append-only, no UPDATE/DELETE) and a minimal
-- notification persistence table for the student dashboard foundation.
-- Full notification delivery (email/SMS/push) is deferred; this table only
-- persists in-app notifications.
-- ===========================================================================

create type public.audit_severity as enum ('info','warning','critical');

-- Append-only guard functions ----------------------------------------------
create or replace function public.prevent_update()
returns trigger language plpgsql as $$
begin
  raise exception 'audit table % is append-only: UPDATE not permitted', TG_TABLE_NAME;
end;
$$;
create or replace function public.prevent_delete()
returns trigger language plpgsql as $$
begin
  raise exception 'audit table % is append-only: DELETE not permitted', TG_TABLE_NAME;
end;
$$;

-- audit_logs (append-only) --------------------------------------------------
create table public.audit_logs (
  id             uuid primary key default extensions.uuid_generate_v4(),
  actor_user_id  uuid references public.profiles (id) on delete set null,
  action         text not null,
  resource_type  text,
  resource_id    uuid,
  previous_value jsonb,
  new_value      jsonb,
  severity       public.audit_severity not null default 'info',
  ip_address     inet,
  user_agent     text,
  correlation_id uuid,
  created_at     timestamptz not null default now()
);
create index audit_logs_actor_idx on public.audit_logs (actor_user_id);
create index audit_logs_action_idx on public.audit_logs (action);
create index audit_logs_resource_idx on public.audit_logs (resource_type, resource_id);
create index audit_logs_created_at_idx on public.audit_logs (created_at);
-- Append-only enforcement: no UPDATE, no DELETE.
create trigger audit_logs_no_update before update on public.audit_logs
  for each row execute function public.prevent_update();
create trigger audit_logs_no_delete before delete on public.audit_logs
  for each row execute function public.prevent_delete();

-- notifications -------------------------------------------------------------
create table public.notifications (
  id         uuid primary key default extensions.uuid_generate_v4(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  type       text not null,
  title      text,
  body       text,
  data       jsonb default '{}'::jsonb,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- notification_preferences --------------------------------------------------
create table public.notification_preferences (
  id            uuid primary key default extensions.uuid_generate_v4(),
  user_id       uuid not null unique references public.profiles (id) on delete cascade,
  email_enabled boolean not null default true,
  sms_enabled   boolean not null default true,
  push_enabled  boolean not null default true,
  prefs         jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger notification_preferences_set_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();
