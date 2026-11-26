-- ===========================================================================
-- NetLodge — Migration 0062: Phase 2 Avatars Storage Bucket
-- ===========================================================================
-- Creates a dedicated `avatars` storage bucket for student profile photos.
--
-- Phase 2 requirement: students must be able to upload a profile photograph.
-- The existing buckets are:
--   property-images   (public, Cloudinary mirror — semantically wrong for avatars)
--   room-photos       (public, Cloudinary mirror — semantically wrong)
--   ticket-attachments (private, support tickets)
--   verification-evidence (private, KYC documents)
--
-- None are appropriate for avatars. A new `avatars` bucket is created with:
--   * public: true  (avatar URLs are displayed in the UI — must be publicly
--                    readable so <img src={avatar_url}> works without signed
--                    URLs on every render)
--   * INSERT: only the owning user (auth.uid() = owner) may upload
--   * UPDATE: only the owner may replace
--   * DELETE: only the owner (or service_role) may delete
--   * SELECT: public (anyone can view an avatar)
--
-- Object path convention: `{profile_id}/{uuid}.{ext}` — the avatar API
-- generates this server-side from the authenticated profile id, preventing
-- path traversal and ownership spoofing.
--
-- The avatar_url stored on `profiles.avatar_url` is the public URL of the
-- object (https://{project}.supabase.co/storage/v1/object/public/avatars/{path}).
-- ===========================================================================

-- 1. Create the bucket (public read).
insert into storage.buckets (id, name, public, avif_autodetection)
values ('avatars', 'avatars', true, false)
on conflict (id) do nothing;

-- 2. Drop any existing policies on the avatars bucket (idempotent).
drop policy if exists avatars_select_public on storage.objects;
drop policy if exists avatars_insert_owner on storage.objects;
drop policy if exists avatars_update_owner on storage.objects;
drop policy if exists avatars_delete_owner on storage.objects;
drop policy if exists avatars_delete_service_role on storage.objects;

-- 3. SELECT — public read (avatars are displayed publicly).
create policy avatars_select_public
  on storage.objects for select
  to public
  using (bucket_id = 'avatars');

-- 4. INSERT — only the owning user may upload to their own path.
--    The object path MUST start with the caller's profile id.
--    self_profile_id() resolves auth.uid() → profiles.id.
create policy avatars_insert_owner
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = self_profile_id()::text
  );

-- 5. UPDATE — only the owner may replace their avatar.
create policy avatars_update_owner
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = self_profile_id()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = self_profile_id()::text
  );

-- 6. DELETE — only the owner may delete their avatar.
create policy avatars_delete_owner
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = self_profile_id()::text
  );

-- 7. DELETE — service_role can delete any avatar (for cleanup / admin ops).
create policy avatars_delete_service_role
  on storage.objects for delete
  to service_role
  using (bucket_id = 'avatars');

-- Done.
