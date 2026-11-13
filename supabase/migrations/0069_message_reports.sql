-- ===========================================================================
-- NetLodge — Migration 0069: Message reports table
-- ===========================================================================
-- Allows students to report inappropriate messages in their conversations.
-- Reports are visible only to the reporter and authorized support staff.
-- ===========================================================================

create table if not exists public.message_reports (
  id uuid primary key default uuid_generate_v4(),
  message_id uuid not null references public.messages(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (length(reason) >= 10 and length(reason) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed', 'actioned')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (message_id, reporter_id)  -- one report per message per reporter
);

-- Index for looking up reports by message
create index if not exists message_reports_message_idx on public.message_reports (message_id);
-- Index for looking up reports by reporter
create index if not exists message_reports_reporter_idx on public.message_reports (reporter_id);
-- Index for staff queue (pending reports)
create index if not exists message_reports_status_idx on public.message_reports (status) where status = 'pending';

-- RLS
alter table public.message_reports enable row level security;

-- Reporter can see their own reports
drop policy if exists message_reports_select_reporter on public.message_reports;
create policy message_reports_select_reporter
  on public.message_reports for select
  to authenticated
  using (reporter_id = self_profile_id());

-- Reporter can insert their own reports
drop policy if exists message_reports_insert_reporter on public.message_reports;
create policy message_reports_insert_reporter
  on public.message_reports for insert
  to authenticated
  with check (reporter_id = self_profile_id());

-- Service role can do everything (for staff review)
-- (service_role bypasses RLS by default)

-- Grants
grant select, insert on public.message_reports to authenticated;
grant all on public.message_reports to service_role;

-- Done.
