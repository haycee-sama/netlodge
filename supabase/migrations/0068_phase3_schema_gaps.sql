-- ===========================================================================
-- NetLodge — Migration 0068: Phase 3 Schema Gaps
-- ===========================================================================
-- 1. Add date_of_birth to student_profiles (nullable — not required for all
--    students, but needed for eligibility verification where applicable).
-- 2. Add verification_status to properties (nullable — defaults to NULL
--    meaning "not yet verified"; updated by verification officers via the
--    existing verification workflow). This replaces the fake
--    `status === "published" ? "approved" : status` badge in the frontend.
-- ===========================================================================

-- 1. date_of_birth on student_profiles
alter table public.student_profiles add column if not exists date_of_birth date;
comment on column public.student_profiles.date_of_birth is 'Student date of birth (nullable, used for eligibility where required)';

-- 2. verification_status on properties
alter table public.properties add column if not exists verification_status text default null;
comment on column public.properties.verification_status is 'Property verification status: null=pending, verified, rejected (set by verification officers)';

-- Backfill: set verification_status='verified' for properties that are
-- already published (they were previously approved for publication).
update public.properties set verification_status = 'verified' where status = 'published' and verification_status is null;

-- Done.
