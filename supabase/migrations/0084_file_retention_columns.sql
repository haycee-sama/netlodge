-- ===========================================================================
-- 0084_file_retention_columns.sql
-- ===========================================================================
-- NDPA compliance: Implement "delete files, keep metadata" policy for
-- KYC documents and verification evidence after 5 years.
--
-- Adds file_deleted_at columns to track when the physical file was deleted
-- from Cloudinary while preserving the database metadata (document type,
-- review status, dates, etc.) for audit trail purposes.
--
-- Also makes document_url/storage_path nullable so they can be set to NULL
-- after the file is deleted from Cloudinary.
-- ===========================================================================

-- ─── kyc_verifications: add file_deleted_at, make document_url nullable ──
alter table public.kyc_verifications
  add column if not exists file_deleted_at timestamptz;

-- Make document_url nullable (was NOT NULL — now nullable for retention)
alter table public.kyc_verifications
  alter column document_url drop not null;

comment on column public.kyc_verifications.file_deleted_at is
  'Timestamp when the KYC document file was deleted from Cloudinary per 5-year retention policy. Metadata is retained for audit.';

-- ─── verification_evidence: add file_deleted_at, make storage_path nullable ─
alter table public.verification_evidence
  add column if not exists file_deleted_at timestamptz;

alter table public.verification_evidence
  alter column storage_path drop not null;

comment on column public.verification_evidence.file_deleted_at is
  'Timestamp when the evidence file was deleted from Cloudinary per 5-year retention policy. Metadata is retained for audit.';

-- ─── ticket_attachments: add file_deleted_at ──────────────────────────────
alter table public.ticket_attachments
  add column if not exists file_deleted_at timestamptz;

comment on column public.ticket_attachments.file_deleted_at is
  'Timestamp when the attachment file was deleted from Cloudinary. Metadata retained.';

NOTIFY pgrst, 'reload schema';
