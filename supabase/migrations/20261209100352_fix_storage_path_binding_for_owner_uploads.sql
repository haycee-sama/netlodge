-- Fix outer-row binding in Storage path checks. Qualify objects.name explicitly;
-- otherwise PostgreSQL resolves unqualified name to the inner properties/units
-- relation and the policy compares a row's own name to itself.
BEGIN;

DROP POLICY IF EXISTS property_images_insert_owner ON storage.objects;
CREATE POLICY property_images_insert_owner ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'property-images'
  AND auth.uid() IS NOT NULL
  AND owner = auth.uid()
  AND EXISTS (
    SELECT 1
    FROM public.properties p
    WHERE p.id::text = (storage.foldername(objects.name))[1]
      AND public.owns_property(public.self_profile_id(), p.id)
  )
);

DROP POLICY IF EXISTS room_photos_insert_owner ON storage.objects;
CREATE POLICY room_photos_insert_owner ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'room-photos'
  AND auth.uid() IS NOT NULL
  AND owner = auth.uid()
  AND (
    EXISTS (
      SELECT 1
      FROM public.units u
      WHERE u.id::text = (storage.foldername(objects.name))[1]
        AND public.owns_property(public.self_profile_id(), u.property_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id::text = (storage.foldername(objects.name))[1]
        AND public.owns_property(public.self_profile_id(), p.id)
    )
  )
);

DO $assert$
DECLARE
  v_property_policy text;
  v_room_policy text;
BEGIN
  SELECT with_check INTO v_property_policy
  FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'property_images_insert_owner';
  SELECT with_check INTO v_room_policy
  FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'room_photos_insert_owner';

  IF v_property_policy IS NULL
     OR position('objects.name' in v_property_policy) = 0
     OR position('p.name' in v_property_policy) > 0 THEN
    RAISE EXCEPTION 'property-images upload policy must bind the outer storage object path';
  END IF;

  IF v_room_policy IS NULL
     OR position('objects.name' in v_room_policy) = 0
     OR position('u.name' in v_room_policy) > 0
     OR position('p.name' in v_room_policy) > 0 THEN
    RAISE EXCEPTION 'room-photos upload policy must bind the outer storage object path';
  END IF;
END;
$assert$;

COMMIT;