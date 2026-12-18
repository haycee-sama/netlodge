-- Consolidate equivalent permissive RLS scopes into one policy per
-- authenticated role/action. Preserve the public promotion read path for anon.

begin;

drop policy if exists property_promotions_admin_select on public.property_promotions;
drop policy if exists property_promotions_public_select on public.property_promotions;
-- Some hosted TEST environments received these exact policies before the
-- migration ledger was synchronized. Recreate them transactionally so replay
-- is safe and the final policy definitions remain deterministic.
drop policy if exists property_promotions_anon_select on public.property_promotions;
drop policy if exists property_promotions_authenticated_select on public.property_promotions;
drop policy if exists verification_cases_insert_authorized on public.verification_cases;
drop policy if exists verification_document_decisions_select_scoped on public.verification_document_decisions;
drop policy if exists verification_documents_select_scoped on public.verification_documents;

create policy property_promotions_anon_select
on public.property_promotions
for select to anon
using (
  status = 'active'
  and placement = 'homepage_sponsored'
  and starts_at <= now()
  and ends_at > now()
  and exists (
    select 1 from public.properties p
    where p.id = property_promotions.property_id
      and p.status = 'published'
      and p.verification_status = 'approved'
  )
);

create policy property_promotions_authenticated_select
on public.property_promotions
for select to authenticated
using (
  (
    status = 'active'
    and placement = 'homepage_sponsored'
    and starts_at <= now()
    and ends_at > now()
    and exists (
      select 1 from public.properties p
      where p.id = property_promotions.property_id
        and p.status = 'published'
        and p.verification_status = 'approved'
    )
  )
  or public.has_permission(public.self_profile_id(), 'admin.properties.manage_all')
);

drop policy if exists verification_cases_insert_property_owner on public.verification_cases;
drop policy if exists verification_cases_insert_self on public.verification_cases;

create policy verification_cases_insert_authorized
on public.verification_cases
for insert to authenticated
with check (
  (
    entity_type = 'property'
    and entity_property_id is not null
    and entity_user_id is null
    and status = 'not_submitted'
    and public.owns_property(public.self_profile_id(), entity_property_id)
    and public.has_permission(public.self_profile_id(), 'landlord.properties.submit_verification')
    and exists (
      select 1 from public.landlord_profiles lp
      where lp.user_id = public.self_profile_id()
        and lp.verification_status = 'approved'
    )
  )
  or
  (
    public.is_account_active(public.self_profile_id())
    and entity_user_id = public.self_profile_id()
    and status = 'not_submitted'
    and (
      (entity_type = 'student' and public.has_role(public.self_profile_id(), 'student'))
      or (entity_type = 'landlord' and public.has_role(public.self_profile_id(), 'landlord'))
      or (entity_type = 'agent' and public.has_role(public.self_profile_id(), 'agent'))
    )
  )
);

drop policy if exists verification_document_decisions_select_property_owner on public.verification_document_decisions;
drop policy if exists verification_document_decisions_select_reviewer on public.verification_document_decisions;

create policy verification_document_decisions_select_scoped
on public.verification_document_decisions
for select to authenticated
using (
  exists (
    select 1
    from public.verification_cases vc
    where vc.id = verification_document_decisions.verification_case_id
      and (
        (
          vc.entity_type = 'property'
          and vc.entity_property_id is not null
          and public.owns_property(public.self_profile_id(), vc.entity_property_id)
        )
        or (
          vc.entity_type = 'student'
          and public.has_permission(public.self_profile_id(), 'verification.students.read')
        )
        or (
          vc.entity_type = 'landlord'
          and public.has_permission(public.self_profile_id(), 'verification.landlords.read')
        )
        or (
          vc.entity_type = 'agent'
          and public.has_permission(public.self_profile_id(), 'verification.agents.read')
        )
        or (
          vc.entity_type = 'property'
          and public.has_permission(public.self_profile_id(), 'verification.properties.read')
        )
        or vc.entity_user_id = public.self_profile_id()
      )
  )
);

drop policy if exists verification_documents_select_private on public.verification_documents;
drop policy if exists verification_documents_select_property_owner on public.verification_documents;

create policy verification_documents_select_scoped
on public.verification_documents
for select to authenticated
using (
  uploaded_by = public.self_profile_id()
  or exists (
    select 1 from public.verification_cases vc
    where vc.id = verification_documents.verification_case_id
      and vc.entity_user_id = public.self_profile_id()
  )
  or public.has_permission(public.self_profile_id(), 'verification.documents.read')
  or public.has_permission(public.self_profile_id(), 'admin.users.read_all')
  or exists (
    select 1 from public.verification_cases vc
    where vc.id = verification_documents.verification_case_id
      and vc.entity_type = 'property'
      and vc.entity_property_id is not null
      and public.owns_property(public.self_profile_id(), vc.entity_property_id)
  )
);

do $assert$
declare
  v_count integer;
begin
  select count(*) into v_count
  from pg_policies
  where schemaname='public' and tablename='property_promotions'
    and cmd='SELECT' and roles='{authenticated}'
    and policyname='property_promotions_authenticated_select';
  if v_count <> 1 then raise exception 'Expected one authenticated property-promotions SELECT policy'; end if;

  select count(*) into v_count
  from pg_policies
  where schemaname='public' and tablename='property_promotions'
    and cmd='SELECT' and roles='{anon}'
    and policyname='property_promotions_anon_select';
  if v_count <> 1 then raise exception 'Expected one anon property-promotions SELECT policy'; end if;

  select count(*) into v_count
  from pg_policies
  where schemaname='public' and tablename='verification_cases'
    and cmd='INSERT' and roles='{authenticated}'
    and policyname='verification_cases_insert_authorized';
  if v_count <> 1 then raise exception 'Expected one authenticated verification-cases INSERT policy'; end if;

  select count(*) into v_count
  from pg_policies
  where schemaname='public' and tablename='verification_document_decisions'
    and cmd='SELECT' and roles='{authenticated}'
    and policyname='verification_document_decisions_select_scoped';
  if v_count <> 1 then raise exception 'Expected one authenticated verification-decisions SELECT policy'; end if;

  select count(*) into v_count
  from pg_policies
  where schemaname='public' and tablename='verification_documents'
    and cmd='SELECT' and roles='{authenticated}'
    and policyname='verification_documents_select_scoped';
  if v_count <> 1 then raise exception 'Expected one authenticated verification-documents SELECT policy'; end if;
end;
$assert$;

commit;
