-- Supabase Storage's current ownership column is owner_id (text).
-- The legacy owner UUID column is deprecated and may be null for service-role
-- uploads. Use owner_id for authenticated direct uploads.

drop policy if exists verification_evidence_insert_case_owner
on storage.objects;

create policy verification_evidence_insert_case_owner
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'verification-evidence'
  and auth.uid() is not null
  and owner_id = auth.uid()::text
  and name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and public.is_account_active(public.self_profile_id())
  and exists (
    select 1
    from public.verification_cases vc
    where vc.id::text = (storage.foldername(name))[1]
      and (
        (
          vc.entity_type in ('student', 'landlord', 'agent')
          and vc.entity_user_id = public.self_profile_id()
        )
        or (
          vc.entity_type = 'property'
          and vc.entity_property_id is not null
          and public.owns_property(public.self_profile_id(), vc.entity_property_id)
        )
      )
  )
);

do $assert$
declare
  v_policy text;
begin
  select with_check into v_policy
  from pg_policies
  where schemaname='storage'
    and tablename='objects'
    and policyname='verification_evidence_insert_case_owner'
    and cmd='INSERT';
  if v_policy is null
     or position('owner_id' in v_policy) = 0
     or position('entity_user_id' in v_policy) = 0
     or position('owns_property' in v_policy) = 0 then
    raise exception 'Verification evidence upload policy is not correctly owner-scoped';
  end if;
end;
$assert$;
