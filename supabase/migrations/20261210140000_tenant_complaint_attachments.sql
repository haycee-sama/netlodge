-- Private evidence attached to tenant complaints.
-- Cloudinary stores the encrypted/private file; this table stores only metadata
-- and the Cloudinary public_id. Access is mediated by authenticated API routes.
create table if not exists public.tenant_complaint_attachments (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.tenant_complaints(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 255),
  content_type text not null,
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  resource_type text not null default 'image' check (resource_type in ('image','raw')),
  created_at timestamptz not null default now()
);

create index if not exists tenant_complaint_attachments_complaint_idx
  on public.tenant_complaint_attachments(complaint_id, created_at);

create index if not exists tenant_complaint_attachments_uploader_idx
  on public.tenant_complaint_attachments(uploaded_by, created_at desc);

alter table public.tenant_complaint_attachments enable row level security;
alter table public.tenant_complaint_attachments force row level security;

revoke all on public.tenant_complaint_attachments from anon, authenticated;
grant all on public.tenant_complaint_attachments to service_role;

drop policy if exists tenant_complaint_attachments_service_role_all
  on public.tenant_complaint_attachments;
create policy tenant_complaint_attachments_service_role_all
  on public.tenant_complaint_attachments
  for all to service_role
  using (true) with check (true);

comment on table public.tenant_complaint_attachments is
  'Private complaint evidence metadata. File bytes are stored as authenticated Cloudinary assets; only authorized API routes may issue expiring download URLs.';

-- Serialize attachment inserts on the parent complaint row so concurrent
-- uploads cannot bypass the five-file limit enforced by the API.
create or replace function public.enforce_tenant_complaint_attachment_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  existing_count integer;
begin
  perform 1
  from public.tenant_complaints
  where id = new.complaint_id
  for update;

  if not found then
    raise exception 'Complaint not found';
  end if;

  select count(*)::integer
    into existing_count
  from public.tenant_complaint_attachments
  where complaint_id = new.complaint_id;

  if existing_count >= 5 then
    raise exception 'A complaint can have up to five evidence files';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_tenant_complaint_attachment_limit() from public, anon, authenticated, service_role;

drop trigger if exists tenant_complaint_attachment_limit
  on public.tenant_complaint_attachments;
create trigger tenant_complaint_attachment_limit
  before insert on public.tenant_complaint_attachments
  for each row execute function public.enforce_tenant_complaint_attachment_limit();
