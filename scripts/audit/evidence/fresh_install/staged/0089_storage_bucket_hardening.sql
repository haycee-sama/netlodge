-- ============================================================================
-- Phase 3 / Migration 0089 — Storage bucket hardening
-- ============================================================================
-- Purpose:
--   Per directive §8 (Supabase Storage access controls):
--     * "MIME type and file size restrictions are enforced where supported."
--     * "Do not make a bucket public merely to fix a failed upload or
--        download."
--
-- Existing state (verified by Phase 3 storage audit):
--   6 buckets in storage.buckets:
--     avatars                public=True  size=None  mimes=None
--     message-attachments    public=False size=None  mimes=None
--     property-images        public=True  size=5MB   mimes=[jpeg,png,webp,gif]
--     room-photos            public=True  size=5MB   mimes=[jpeg,png,webp,gif]
--     ticket-attachments     public=False size=10MB  mimes=[jpeg,png,pdf,webp,txt]
--     verification-evidence  public=False size=10MB  mimes=[jpeg,png,pdf,webp]
--
--   avatars and message-attachments have NO file size limit and NO MIME
--   filter. This means:
--     * A user could upload a 100MB file to the public avatars bucket
--       (storage costs and potential abuse).
--     * A user could upload an executable, HTML, or arbitrary file masquerading
--       as an avatar or message attachment (XSS / malware risk via download).
--
-- Hardening applied:
--   * avatars: file_size_limit = 2 MB (2_097_152 bytes)
--              allowed_mime_types = ['image/jpeg','image/png','image/webp']
--   * message-attachments: file_size_limit = 10 MB (10_485_760 bytes)
--              allowed_mime_types = ['image/jpeg','image/png','application/pdf',
--                                    'image/webp','text/plain']
--
--   These limits match the existing ticket-attachments bucket, which is a
--   comparable use case (user-uploaded documents).
--
-- This migration modifies storage.buckets rows in place. It does NOT:
--   * Change any bucket's public/private status
--   * Drop or modify any storage.objects RLS policy
--   * Affect existing objects in the buckets (already-uploaded files keep
--     their paths; the new limits apply only to FUTURE uploads)
--
-- Rollback: see 0089_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. avatars — limit to 2MB and image MIME types
-- ---------------------------------------------------------------------------
UPDATE storage.buckets
  SET file_size_limit = 2097152,            -- 2 MiB
      allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']::text[]
  WHERE id = 'avatars';

-- ---------------------------------------------------------------------------
-- 2. message-attachments — limit to 10MB and document/image MIME types
-- ---------------------------------------------------------------------------
UPDATE storage.buckets
  SET file_size_limit = 10485760,           -- 10 MiB
      allowed_mime_types = ARRAY['image/jpeg','image/png','application/pdf',
                                 'image/webp','text/plain']::text[]
  WHERE id = 'message-attachments';

-- ---------------------------------------------------------------------------
-- 3. Comment
-- ---------------------------------------------------------------------------
-- NOTE: COMMENT ON TABLE storage.buckets requires ownership of the table,
-- which is held by supabase_storage_admin (a platform-managed role we
-- cannot SET ROLE to from the postgres context). We omit the COMMENT here
-- to avoid a permissions failure; the migration is documented in the
-- Phase 3 report instead. The UPDATE statements above succeed because
-- postgres has UPDATE privilege on the table; only the lifecycle-control
-- columns are gated by the protect_bucket_control_update trigger, which
-- does not affect file_size_limit or allowed_mime_types.
