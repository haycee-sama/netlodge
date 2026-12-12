-- Student refund destinations are scoped to one refund ticket and encrypted
-- before they reach PostgreSQL. No reusable student bank-account profile exists.
create table if not exists public.refund_destinations (
  id uuid primary key default gen_random_uuid(),
  support_ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  account_name text not null,
  bank_code text not null,
  bank_name text not null,
  account_number_ciphertext text not null,
  account_number_nonce text not null,
  account_number_auth_tag text not null,
  account_number_last4 text not null check (account_number_last4 ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint refund_destinations_one_per_ticket unique (support_ticket_id),
  constraint refund_destinations_account_number_length check (length(account_number_last4) = 4)
);

create index if not exists refund_destinations_requester_idx
  on public.refund_destinations(requester_id, created_at desc);

alter table public.refund_destinations enable row level security;
alter table public.refund_destinations force row level security;

-- The app uses a narrowly scoped server-side service-role operation only after
-- verifying the authenticated ticket owner. Authenticated clients cannot read
-- or write encrypted destination records directly.
revoke all on public.refund_destinations from anon, authenticated;
grant all on public.refund_destinations to service_role;
drop policy if exists refund_destinations_service_role_all on public.refund_destinations;
create policy refund_destinations_service_role_all
  on public.refund_destinations for all to service_role
  using (true) with check (true);
