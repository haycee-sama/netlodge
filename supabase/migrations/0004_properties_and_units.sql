-- ===========================================================================
-- NetLodge — Migration 0004: Properties, Ownership, Units & Media
-- ===========================================================================
-- Core marketplace inventory. CRITICAL: a property is NOT the bookable entity.
-- The bookable entity is a unit. A property may contain many units (a hostel
-- block can have hundreds of rooms). Ownership is modelled separately from the
-- property record so co-ownership and ownership transfer are supported without
-- rewriting the property row.
--
-- Money is stored in KOBO (bigint) per the financial rules. Rent, caution fee
-- and legal fee are landlord-defined. Platform fees (service fee 5.5%, finding
-- fee 10%) are NOT stored here — they belong to the future fee_configurations
-- table (Phase 3 designs, does not implement, financial domain).
-- ===========================================================================

create type public.property_type as enum
  ('hostel_block','apartment_building','terrace_house','detached_house',
   'self_contain_block','shared_house');

create type public.property_status as enum
  ('draft','pending_verification','verified','rejected','published',
   'unpublished','archived','suspended');

create type public.unit_type as enum
  ('single_room','self_contain','shared_room','bed_space','apartment','studio');

create type public.unit_status as enum
  ('available','held','occupied','maintenance','off_market');

create type public.media_type as enum ('image','video','panorama');

create type public.property_document_type as enum
  ('ownership','management_authority','incorporation','tax_clearance',
   'inspection_report','other');

-- properties ----------------------------------------------------------------
create table public.properties (
  id              uuid primary key default extensions.uuid_generate_v4(),
  name            text not null,
  description     text,
  property_type   public.property_type not null,
  status          public.property_status not null default 'draft',
  university_id   uuid references public.universities (id) on delete set null,
  neighbourhood_id uuid references public.neighbourhoods (id) on delete set null,
  city_id         uuid references public.cities (id) on delete set null,
  state_id        uuid references public.states (id) on delete set null,
  address         text,
  lat             numeric(10,7),
  lng             numeric(10,7),
  house_rules     text,
  contact_phone   text,
  published_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index properties_status_idx on public.properties (status);
create index properties_university_idx on public.properties (university_id);
create index properties_neighbourhood_idx on public.properties (neighbourhood_id);
create index properties_city_idx on public.properties (city_id);
create index properties_state_idx on public.properties (state_id);
create trigger properties_set_updated_at before update on public.properties
  for each row execute function public.set_updated_at();

-- property_ownerships -------------------------------------------------------
-- Ownership is SEPARATE from the property record and from management
-- authorization (agent assignments, migration 0005). Supports co-ownership
-- via multiple rows; is_primary_owner marks the controlling owner.
create table public.property_ownerships (
  id                uuid primary key default extensions.uuid_generate_v4(),
  property_id       uuid not null references public.properties (id) on delete cascade,
  landlord_user_id  uuid not null references public.profiles (id) on delete cascade,
  ownership_share   numeric(5,2) not null default 100.00
                      check (ownership_share > 0 and ownership_share <= 100),
  is_primary_owner  boolean not null default true,
  assigned_at       timestamptz not null default now(),
  unique (property_id, landlord_user_id)
);
create index property_ownerships_property_idx on public.property_ownerships (property_id);
create index property_ownerships_landlord_idx on public.property_ownerships (landlord_user_id);

-- units ---------------------------------------------------------------------
-- The individually bookable accommodation. A booking (future) references a
-- unit, not a property. Each unit has its own rent, fees, capacity, status.
create table public.units (
  id              uuid primary key default extensions.uuid_generate_v4(),
  property_id     uuid not null references public.properties (id) on delete cascade,
  name            text not null,
  unit_type       public.unit_type not null,
  status          public.unit_status not null default 'available',
  capacity        integer not null default 1 check (capacity >= 1),
  -- money in kobo
  rent_kobo       bigint not null check (rent_kobo >= 0),
  caution_fee_kobo bigint not null default 0 check (caution_fee_kobo >= 0),
  legal_fee_kobo  bigint not null default 0 check (legal_fee_kobo >= 0),
  available_from  date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index units_property_idx on public.units (property_id);
create index units_status_idx on public.units (status);
create index units_unit_type_idx on public.units (unit_type);
create index units_rent_idx on public.units (rent_kobo);
create trigger units_set_updated_at before update on public.units
  for each row execute function public.set_updated_at();

-- property_facilities (many-to-many: facility is a free text tag here) ------
create table public.property_facilities (
  property_id uuid not null references public.properties (id) on delete cascade,
  facility    text not null,
  primary key (property_id, facility)
);

-- unit_facilities -----------------------------------------------------------
create table public.unit_facilities (
  unit_id   uuid not null references public.units (id) on delete cascade,
  facility  text not null,
  primary key (unit_id, facility)
);

-- property_images -----------------------------------------------------------
-- Stores metadata only; the binary lives in Supabase Storage (property-images
-- bucket). storage_path is the object key.
create table public.property_images (
  id            uuid primary key default extensions.uuid_generate_v4(),
  property_id   uuid not null references public.properties (id) on delete cascade,
  media_type    public.media_type not null default 'image',
  storage_path  text not null,
  is_cover      boolean not null default false,
  display_order integer not null default 0,
  created_at    timestamptz not null default now()
);
create index property_images_property_idx on public.property_images (property_id);

-- unit_images ---------------------------------------------------------------
create table public.unit_images (
  id            uuid primary key default extensions.uuid_generate_v4(),
  unit_id       uuid not null references public.units (id) on delete cascade,
  media_type    public.media_type not null default 'image',
  storage_path  text not null,
  is_cover      boolean not null default false,
  display_order integer not null default 0,
  created_at    timestamptz not null default now()
);
create index unit_images_unit_idx on public.unit_images (unit_id);

-- property_documents (private) ----------------------------------------------
-- Ownership / inspection evidence. Storage lives in a PRIVATE bucket
-- (verification-evidence). Never publicly readable.
create table public.property_documents (
  id            uuid primary key default extensions.uuid_generate_v4(),
  property_id   uuid not null references public.properties (id) on delete cascade,
  document_type public.property_document_type not null,
  storage_path  text not null,
  uploaded_by   uuid not null references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index property_documents_property_idx on public.property_documents (property_id);
