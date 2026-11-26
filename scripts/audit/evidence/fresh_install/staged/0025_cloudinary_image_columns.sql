-- ===========================================================================
-- NetLodge — Migration 0025: Cloudinary image metadata columns
-- ===========================================================================
-- Adds Cloudinary-specific columns to property_images and unit_images.
-- The existing `storage_path` column is made nullable for backward
-- compatibility (existing Supabase Storage images retain their paths; new
-- Cloudinary images use cloudinary_public_id instead).
--
-- A CHECK constraint ensures at least one storage identifier is set.
-- ===========================================================================

alter table public.property_images alter column storage_path drop not null;
alter table public.unit_images alter column storage_path drop not null;

alter table public.property_images
  add column if not exists cloudinary_public_id text,
  add column if not exists cloudinary_asset_id text,
  add column if not exists format text,
  add column if not exists width integer,
  add column if not exists height integer,
  add column if not exists bytes bigint,
  add column if not exists uploaded_by uuid references public.profiles(id) on delete set null;

alter table public.unit_images
  add column if not exists cloudinary_public_id text,
  add column if not exists cloudinary_asset_id text,
  add column if not exists format text,
  add column if not exists width integer,
  add column if not exists height integer,
  add column if not exists bytes bigint,
  add column if not exists uploaded_by uuid references public.profiles(id) on delete set null;

-- Ensure at least one storage identifier is set
alter table public.property_images
  add constraint property_images_storage_check
  check (storage_path is not null or cloudinary_public_id is not null);

alter table public.unit_images
  add constraint unit_images_storage_check
  check (storage_path is not null or cloudinary_public_id is not null);

-- Index for Cloudinary public_id lookups (verification + dedup)
create index if not exists property_images_cloudinary_pid_idx
  on public.property_images (cloudinary_public_id) where cloudinary_public_id is not null;
create index if not exists unit_images_cloudinary_pid_idx
  on public.unit_images (cloudinary_public_id) where cloudinary_public_id is not null;
