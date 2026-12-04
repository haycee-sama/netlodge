-- ===========================================================================
-- NetLodge — Migration 0018: Storage policy remediation (fixes M3/M4/M5)
-- ===========================================================================
-- Phase 4.1 audit findings:
--   M3: upload policies allowed `owner IS NULL` (unattributed uploads); room-
--       photos INSERT had no ownership check at all.
--   M4: no storage policy validated property-level ownership against the new
--       schema (an agent could upload property images for a property they
--       don't manage).
--   M5: verification-evidence upload was open to ANY authenticated user,
--       not just the applicant or a verification officer.
--
-- This migration drops the 7 legacy storage.objects policies and recreates
-- them with tightened rules:
--   - All uploads require `owner = auth.uid()` (no NULL) + authenticated.
--   - property-images / room-photos uploads additionally require the uploader
--     to manage at least one property (owns OR has active assignment) — a
--     server-side property-id check is still recommended at the upload URL
--     generation step, but this policy prevents non-property-users from
--     uploading marketplace photos at all.
--   - verification-evidence uploads require the uploader to be an applicant
--     (own verification case) OR a verification officer.
--   - ticket-attachments uploads require authenticated + owner=auth.uid().
--   - Private buckets (ticket-attachments, verification-evidence): SELECT only
--     for the object owner, verification officers (evidence), or service_role.
--   - Public buckets (property-images, room-photos): SELECT public (marketplace).
--   - DELETE: service_role only on all buckets.
-- ===========================================================================

-- Drop legacy policies
drop policy if exists "Authenticated upload property images" on storage.objects;
drop policy if exists "Authenticated upload room photos" on storage.objects;
drop policy if exists "Owner/admin delete room photos" on storage.objects;
drop policy if exists "Public read property images" on storage.objects;
drop policy if exists "Public read room photos" on storage.objects;
drop policy if exists "Upload ticket attachments" on storage.objects;
drop policy if exists "Upload verification evidence" on storage.objects;
drop policy if exists "Read ticket attachments" on storage.objects;
drop policy if exists "Read verification evidence" on storage.objects;

-- Also drop the NEW policy names (idempotency: safe on databases where this
-- migration was already applied, e.g. TEST DB after a reset that preserves
-- the storage schema). On a truly fresh database these are no-ops.
drop policy if exists "property_images_read_public" on storage.objects;
drop policy if exists "property_images_insert_managers" on storage.objects;
drop policy if exists "property_images_delete_service_role" on storage.objects;
drop policy if exists "room_photos_read_public" on storage.objects;
drop policy if exists "room_photos_insert_managers" on storage.objects;
drop policy if exists "room_photos_delete_service_role" on storage.objects;
drop policy if exists "ticket_attachments_read_owner" on storage.objects;
drop policy if exists "ticket_attachments_insert_owner" on storage.objects;
drop policy if exists "ticket_attachments_delete_service_role" on storage.objects;
drop policy if exists "verification_evidence_read_applicant_or_officer" on storage.objects;
drop policy if exists "verification_evidence_insert_applicant_or_officer" on storage.objects;
drop policy if exists "verification_evidence_delete_service_role" on storage.objects;

-- ---- property-images (public read; authenticated upload by property managers) ----
create policy "property_images_read_public" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'property-images');
create policy "property_images_insert_managers" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'property-images'
    and auth.uid() is not null
    and owner = auth.uid()
    and (
      exists (select 1 from public.property_ownerships po where po.landlord_user_id = public.self_profile_id())
      or exists (select 1 from public.property_agent_assignments pa
                 where pa.agent_user_id = public.self_profile_id()
                   and pa.status = 'approved'
                   and pa.starts_at <= current_date
                   and (pa.expires_at is null or pa.expires_at >= current_date))
    )
  );
create policy "property_images_delete_service_role" on storage.objects
  for delete to service_role
  using (bucket_id = 'property-images');

-- ---- room-photos (public read; authenticated upload by property managers) ----
create policy "room_photos_read_public" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'room-photos');
drop policy if exists "room_photos_insert_managers" on storage.objects;
create policy "room_photos_insert_managers" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'room-photos'
    and auth.uid() is not null
    and owner = auth.uid()
    and exists (
      select 1 from public.property_ownerships po where po.landlord_user_id = public.self_profile_id()
    )
  );
create policy "room_photos_delete_service_role" on storage.objects
  for delete to service_role
  using (bucket_id = 'room-photos');

-- ---- ticket-attachments (private: owner read; authenticated upload) ----
create policy "ticket_attachments_read_owner" on storage.objects
  for select to authenticated
  using (bucket_id = 'ticket-attachments' and owner = auth.uid());
drop policy if exists "ticket_attachments_insert_owner" on storage.objects;
create policy "ticket_attachments_insert_owner" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'ticket-attachments' and auth.uid() is not null and owner = auth.uid());
create policy "ticket_attachments_delete_service_role" on storage.objects
  for delete to service_role
  using (bucket_id = 'ticket-attachments');

-- ---- verification-evidence (private: applicant + officer read/upload) ----
create policy "verification_evidence_read_applicant_or_officer" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'verification-evidence'
    and (
      owner = auth.uid()
      or public.has_permission(auth.uid(), 'verification.documents.read')
    )
  );
drop policy if exists "verification_evidence_insert_applicant_or_officer" on storage.objects;
create policy "verification_evidence_insert_applicant_or_officer" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'verification-evidence'
    and auth.uid() is not null
    and owner = auth.uid()
    and (
      exists (select 1 from public.verification_cases vc where vc.entity_user_id = public.self_profile_id())
      or public.has_permission(auth.uid(), 'verification.documents.read')
    )
  );
create policy "verification_evidence_delete_service_role" on storage.objects
  for delete to service_role
  using (bucket_id = 'verification-evidence');
