-- ===========================================================================
-- NetLodge — Migration 0070: Review images + message attachments
-- ===========================================================================
-- Phase 3: Two new tables + one new storage bucket for:
--   1. Review images — students can upload photos with their property reviews
--   2. Message attachments — students can share files in conversations
-- ===========================================================================

-- 1. Review images table
create table if not exists public.review_images (
  id uuid primary key default uuid_generate_v4(),
  review_id uuid not null references public.reviews(id) on delete cascade,
  storage_path text not null,
  cloudinary_public_id text,
  display_order integer not null default 0,
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists review_images_review_idx on public.review_images (review_id);

alter table public.review_images enable row level security;

-- Anyone can see published review images (public reviews)
drop policy if exists review_images_select_public on public.review_images;
create policy review_images_select_public
  on public.review_images for select
  to public
  using (
    exists (
      select 1 from public.reviews r
      where r.id = review_images.review_id and r.status = 'published'
    )
  );

-- Only the review author can insert images
drop policy if exists review_images_insert_author on public.review_images;
create policy review_images_insert_author
  on public.review_images for insert
  to authenticated
  with check (
    exists (
      select 1 from public.reviews r
      where r.id = review_images.review_id
        and r.student_id = self_profile_id()
    )
  );

-- Only the review author can delete their images
drop policy if exists review_images_delete_author on public.review_images;
create policy review_images_delete_author
  on public.review_images for delete
  to authenticated
  using (
    exists (
      select 1 from public.reviews r
      where r.id = review_images.review_id
        and r.student_id = self_profile_id()
    )
  );

grant select, insert, delete on public.review_images to authenticated;
grant all on public.review_images to service_role;

-- 2. Message attachments table
create table if not exists public.message_attachments (
  id uuid primary key default uuid_generate_v4(),
  message_id uuid not null references public.messages(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  content_type text not null,
  file_size bigint not null,
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists message_attachments_message_idx on public.message_attachments (message_id);

alter table public.message_attachments enable row level security;

-- Conversation participants can see attachments
drop policy if exists message_attachments_select_participant on public.message_attachments;
create policy message_attachments_select_participant
  on public.message_attachments for select
  to authenticated
  using (
    exists (
      select 1 from public.messages m
      join public.conversations c on c.id = m.conversation_id
      where m.id = message_attachments.message_id
        and (c.student_id = self_profile_id() or c.landlord_id = self_profile_id() or c.agent_id = self_profile_id())
    )
  );

-- Only the message sender can insert attachments
drop policy if exists message_attachments_insert_sender on public.message_attachments;
create policy message_attachments_insert_sender
  on public.message_attachments for insert
  to authenticated
  with check (
    exists (
      select 1 from public.messages m
      where m.id = message_attachments.message_id
        and m.sender_id = self_profile_id()
    )
  );

-- Only the sender can delete their attachments
drop policy if exists message_attachments_delete_sender on public.message_attachments;
create policy message_attachments_delete_sender
  on public.message_attachments for delete
  to authenticated
  using (uploaded_by = self_profile_id());

grant select, insert, delete on public.message_attachments to authenticated;
grant all on public.message_attachments to service_role;

-- 3. Storage bucket for message attachments (private)
insert into storage.buckets (id, name, public, avif_autodetection)
values ('message-attachments', 'message-attachments', false, false)
on conflict (id) do nothing;

-- Storage policies for message-attachments bucket
drop policy if exists message_attachments_storage_select_participant on storage.objects;
create policy message_attachments_storage_select_participant
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'message-attachments'
    and exists (
      select 1 from public.message_attachments ma
      join public.messages m on m.id = ma.message_id
      join public.conversations c on c.id = m.conversation_id
      where ma.storage_path = objects.name
        and (c.student_id = self_profile_id() or c.landlord_id = self_profile_id() or c.agent_id = self_profile_id())
    )
  );

drop policy if exists message_attachments_storage_insert_sender on storage.objects;
create policy message_attachments_storage_insert_sender
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'message-attachments'
    and (storage.foldername(name))[1] = self_profile_id()::text
  );

drop policy if exists message_attachments_storage_delete_sender on storage.objects;
create policy message_attachments_storage_delete_sender
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'message-attachments'
    and (storage.foldername(name))[1] = self_profile_id()::text
  );

drop policy if exists message_attachments_storage_delete_service_role on storage.objects;
create policy message_attachments_storage_delete_service_role
  on storage.objects for delete
  to service_role
  using (bucket_id = 'message-attachments');

-- Done.
