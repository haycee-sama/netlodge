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
