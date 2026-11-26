-- ===========================================================================
-- NetLodge — Migration 0006: Verification Records & Document Metadata
-- ===========================================================================
-- Auditable verification workflow for students, landlords, agents and
-- properties. Verification status also lives on each role profile
-- (student_profiles / landlord_profiles / agent_profiles) for fast access;
-- this table holds the full case + decision history.
--
-- Sensitive documents are NEVER stored in publicly accessible tables or
-- buckets. property_documents and verification_documents store METADATA only
-- (storage_path); the binary lives in the PRIVATE verification-evidence
-- Supabase Storage bucket, accessed via signed URLs with authorization checks
-- (enforced in Phase 5 storage policies).
-- ===========================================================================

create type public.verification_entity_type as enum
  ('student','landlord','agent','property');

create type public.verification_evidence_type as enum
  ('identity','address','ownership','management_authority',
   'incorporation','tax_clearance','inspection_report','student_id');

create type public.verification_decision as enum
  ('approved','rejected','resubmission_required','additional_documents_required');

-- verification_cases --------------------------------------------------------
create table public.verification_cases (
  id                 uuid primary key default extensions.uuid_generate_v4(),
  entity_type        public.verification_entity_type not null,
  entity_user_id     uuid references public.profiles (id) on delete cascade,
  entity_property_id uuid references public.properties (id) on delete cascade,
  status             public.verification_status not null default 'pending',
  submitted_at       timestamptz not null default now(),
  reviewed_by        uuid references public.profiles (id) on delete set null,
  reviewed_at        timestamptz,
  decision_notes     text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- exactly one entity reference per case
  constraint verification_case_one_entity check (
    (entity_user_id is not null and entity_property_id is null)
    or (entity_user_id is null and entity_property_id is not null)
  )
);
create index verification_cases_entity_user_idx
  on public.verification_cases (entity_user_id);
create index verification_cases_entity_property_idx
  on public.verification_cases (entity_property_id);
create index verification_cases_status_idx
  on public.verification_cases (status);
create trigger verification_cases_set_updated_at
  before update on public.verification_cases
  for each row execute function public.set_updated_at();

-- verification_documents (metadata only; binary in private storage) ---------
create table public.verification_documents (
  id                  uuid primary key default extensions.uuid_generate_v4(),
  verification_case_id uuid not null references public.verification_cases (id) on delete cascade,
  evidence_type       public.verification_evidence_type not null,
  storage_path        text not null,
  uploaded_by         uuid not null references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now()
);
create index verification_documents_case_idx
  on public.verification_documents (verification_case_id);

-- verification_decisions (append-only history) -----------------------------
create table public.verification_decisions (
  id                  uuid primary key default extensions.uuid_generate_v4(),
  verification_case_id uuid not null references public.verification_cases (id) on delete cascade,
  decision            public.verification_decision not null,
  decided_by          uuid not null references public.profiles (id) on delete set null,
  reason              text,
  decided_at          timestamptz not null default now()
);
create index verification_decisions_case_idx
  on public.verification_decisions (verification_case_id);
