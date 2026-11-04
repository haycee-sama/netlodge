-- Migration 0048: Saved searches + room comparison + move-in/move-out
-- Adds saved_searches table for NL-D-SEARCH-003
-- Adds move_in_out_records table for GA-STU-002

create table if not exists public.saved_searches (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  filters jsonb not null,
  last_notified_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_saved_searches_user on public.saved_searches(user_id, created_at desc);
create index if not exists idx_saved_searches_active on public.saved_searches(user_id) where is_active = true;

alter table public.saved_searches enable row level security;
drop policy if exists "Saved searches: users manage own" on public.saved_searches;
create policy "Saved searches: users manage own"
  on public.saved_searches for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Move-in/move-out records
create table if not exists public.move_in_out_records (
  id uuid primary key default uuid_generate_v4(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('move_in', 'move_out')),
  photo_1_path text,
  photo_2_path text,
  photo_3_path text,
  notes text,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_move_in_out_booking on public.move_in_out_records(booking_id, type);

alter table public.move_in_out_records enable row level security;
drop policy if exists "Move records: booking participants" on public.move_in_out_records;
create policy "Move records: booking participants"
  on public.move_in_out_records for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.bookings b
      where b.id = move_in_out_records.booking_id
      and (b.student_id = auth.uid()
        or exists (
          select 1 from public.rentable_units ru
          join public.properties p on p.id = ru.property_id
          where ru.id = b.rentable_unit_id and p.landlord_id = auth.uid()
        )
        or public.is_admin(auth.uid())
      )
    )
  );

drop policy if exists "Move records: insert own" on public.move_in_out_records;
create policy "Move records: insert own"
  on public.move_in_out_records for insert to authenticated
  with check (user_id = auth.uid());

comment on table public.saved_searches is 'User saved search filters for daily alert emails (NL-D-SEARCH-003)';
comment on table public.move_in_out_records is 'Move-in/move-out photo evidence (GA-STU-002)';
