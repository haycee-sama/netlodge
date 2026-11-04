-- ===========================================================================
-- 0057_submit_property_for_verification_rpc.sql
--
-- Fixes two bugs:
-- A. "permission denied for table properties" — landlords couldn't resubmit
--    a rejected property for verification because the client-side code does
--    a direct UPDATE on properties (status + verification_status), but
--    authenticated users have NO column-level UPDATE grant on those columns.
--    Only postgres/service_role can update them.
--
-- B. Duplicate verification submissions — landlord clicks "Submit" multiple
--    times, creating multiple verification_cases before the first one's
--    status updates. The client-side check is not atomic.
--
-- Fix: a single SECURITY DEFINER RPC that atomically:
--   1. Verifies the caller owns the property
--   2. Checks the property is in a submittable state (draft, rejected, or
--      pending_verification with info_requested case)
--   3. Checks for existing pending/under_review case → BLOCKS if found
--   4. If existing case is info_requested → closes it, allows resubmit
--   5. Creates a new verification_case
--   6. Updates property.status + verification_status (bypasses column grants)
--   7. Returns the new case ID
-- ===========================================================================

create or replace function public.submit_property_for_verification(
  p_property_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property     public.properties%rowtype;
  v_caller_id    uuid := auth.uid();
  v_existing     public.verification_cases%rowtype;
  v_reference    text;
  v_case_id      uuid;
begin
  -- 1. Load the property (RLS would block, but SECURITY DEFINER bypasses.
  --    We check ownership manually.)
  select * into v_property from public.properties where id = p_property_id for update;
  if not found then
    raise exception 'Property not found';
  end if;
  if v_property.landlord_id is distinct from v_caller_id then
    -- Check if caller is super_admin (can submit on behalf)
    if not public.has_role(v_caller_id, 'super_admin'::public.user_role) then
      raise exception 'You do not own this property';
    end if;
  end if;

  -- 2. Validate status — allow from draft, rejected, or pending_verification
  if v_property.status not in ('draft', 'rejected', 'pending_verification') then
    raise exception 'Property must be in draft, rejected, or pending_verification state (current: %)', v_property.status;
  end if;

  -- 3. Check for existing active verification case
  select * into v_existing from public.verification_cases
    where entity_type = 'property'
      and entity_id = p_property_id
      and status in ('pending', 'under_review', 'info_requested')
    order by created_at desc
    limit 1;

  if found then
    if v_existing.status = 'info_requested' then
      -- Close the old case — landlord is resubmitting with new info
      update public.verification_cases set
        status = 'needs_information',
        review_notes = coalesce(review_notes, '') || ' | Landlord resubmitted with updated documents.',
        updated_at = now()
      where id = v_existing.id;
    else
      -- Case is pending or under_review — BLOCK
      raise exception 'This property is already under review. Wait for the verification officer to finish before submitting again.';
    end if;
  end if;

  -- 4. Generate reference
  v_reference := 'PRP-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6));

  -- 5. Create verification case
  insert into public.verification_cases (
    reference, entity_type, entity_id, entity_label,
    submission_type, status, priority, submitted_at,
    outstanding_actions
  ) values (
    v_reference, 'property', p_property_id, v_property.name,
    'property_listing', 'pending', 'medium', now(),
    array['review_property_photos', 'verify_address', 'check_ownership']
  )
  returning id into v_case_id;

  -- 6. Update property status (bypasses column-level grants via SECURITY DEFINER)
  update public.properties set
    status = 'pending_verification',
    verification_status = 'pending',
    updated_at = now()
  where id = p_property_id;

  -- 7. Audit log
  perform public.record_audit(
    v_caller_id,
    null,
    'landlord'::public.user_role,
    'verification'::public.audit_category,
    'verification.submit',
    'property',
    p_property_id::text,
    'Property submitted for verification: ' || v_property.name,
    'info'::public.audit_severity
  );

  return v_case_id;
end;
$$;

do $$ begin
  grant execute on function public.submit_property_for_verification(uuid) to authenticated, service_role;
exception when duplicate_object then null;
end $$;
