-- ===========================================================================
-- NetLodge — Migration 0003: University & Location Directory
-- ===========================================================================
-- Normalized Nigerian geographic directory + universities. Avoids storing
-- location names as uncontrolled text on properties. Supports accommodation
-- discovery around universities.
--
-- Hierarchy: state -> lga -> city -> neighbourhood
-- Universities sit in a state (required) and optionally a city/campus.
-- PostGIS is NOT installed: the location requirement is directory-based
-- (university/city/neighbourhood filtering), not geospatial-range-based.
-- lat/lng are stored on properties as plain numeric for future use without
-- requiring PostGIS.
-- ===========================================================================

create type public.university_type as enum ('federal','state','private');

create table public.states (
  id          uuid primary key default extensions.uuid_generate_v4(),
  name        text not null unique,
  code        text not null unique,
  created_at  timestamptz not null default now()
);

create table public.lgas (
  id          uuid primary key default extensions.uuid_generate_v4(),
  state_id    uuid not null references public.states (id) on delete cascade,
  name        text not null,
  unique (state_id, name)
);
create index lgas_state_idx on public.lgas (state_id);

create table public.cities (
  id          uuid primary key default extensions.uuid_generate_v4(),
  state_id    uuid not null references public.states (id) on delete cascade,
  lga_id      uuid references public.lgas (id) on delete set null,
  name        text not null,
  unique (state_id, name)
);
create index cities_state_idx on public.cities (state_id);
create index cities_lga_idx on public.cities (lga_id);

create table public.neighbourhoods (
  id          uuid primary key default extensions.uuid_generate_v4(),
  city_id     uuid not null references public.cities (id) on delete cascade,
  name        text not null,
  unique (city_id, name)
);
create index neighbourhoods_city_idx on public.neighbourhoods (city_id);

create table public.universities (
  id          uuid primary key default extensions.uuid_generate_v4(),
  name        text not null unique,
  short_name  text,
  type        public.university_type not null default 'state',
  state_id    uuid not null references public.states (id) on delete restrict,
  city_id     uuid references public.cities (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index universities_state_idx on public.universities (state_id);
create index universities_city_idx on public.universities (city_id);
create index universities_name_idx on public.universities (name);

create table public.campuses (
  id            uuid primary key default extensions.uuid_generate_v4(),
  university_id uuid not null references public.universities (id) on delete cascade,
  name          text not null,
  city_id       uuid references public.cities (id) on delete set null,
  unique (university_id, name)
);
create index campuses_university_idx on public.campuses (university_id);

-- Now add the deferred FK from student_profiles.university_id -> universities
alter table public.student_profiles
  add constraint student_profiles_university_fk
  foreign key (university_id) references public.universities (id) on delete set null;
