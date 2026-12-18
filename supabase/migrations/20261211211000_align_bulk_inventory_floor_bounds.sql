-- Correct the floor-level validation to match public.floors.level (minimum -5).
BEGIN;
CREATE OR REPLACE FUNCTION public.bulk_create_property_inventory(
  p_property_id uuid,
  p_floors jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_actor uuid := public.self_profile_id();
  v_floor jsonb;
  v_unit jsonb;
  v_floor_id uuid;
  v_floor_count integer := 0;
  v_unit_count integer := 0;
  v_floor_units integer;
  v_label text;
  v_level integer;
  v_name text;
  v_unit_type public.unit_type;
  v_created_units jsonb := '[]'::jsonb;
  v_created_floors jsonb := '[]'::jsonb;
  v_unit_id uuid;
  v_names text[] := ARRAY[]::text[];
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Active authenticated account required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.owns_property(v_actor, p_property_id)
     OR NOT public.has_permission(v_actor, 'landlord.units.create_own') THEN
    RAISE EXCEPTION 'Not authorized to create inventory for this property' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_floors) <> 'array'
     OR jsonb_array_length(p_floors) < 1
     OR jsonb_array_length(p_floors) > 20 THEN
    RAISE EXCEPTION 'Provide between 1 and 20 floors' USING ERRCODE = '22023';
  END IF;

  -- Validate every floor and unit before writing anything.
  FOR v_floor IN SELECT value FROM jsonb_array_elements(p_floors)
  LOOP
    v_floor_count := v_floor_count + 1;
    IF jsonb_typeof(v_floor) <> 'object'
       OR jsonb_typeof(v_floor->'units') <> 'array'
       OR jsonb_array_length(v_floor->'units') < 1 THEN
      RAISE EXCEPTION 'Each floor must contain at least one room' USING ERRCODE = '22023';
    END IF;
    v_label := btrim(COALESCE(v_floor->>'label',''));
    v_level := (v_floor->>'level')::integer;
    IF length(v_label) NOT BETWEEN 1 AND 80 OR v_level NOT BETWEEN -5 AND 100 THEN
      RAISE EXCEPTION 'Invalid floor label or floor level' USING ERRCODE = '22023';
    END IF;
    v_floor_units := jsonb_array_length(v_floor->'units');
    IF v_floor_units > 100 THEN
      RAISE EXCEPTION 'Each floor can contain at most 100 rooms' USING ERRCODE = '22023';
    END IF;
    v_unit_count := v_unit_count + v_floor_units;
    IF v_unit_count > 500 THEN
      RAISE EXCEPTION 'A bulk operation is limited to 500 rooms' USING ERRCODE = '22023';
    END IF;
    FOR v_unit IN SELECT value FROM jsonb_array_elements(v_floor->'units')
    LOOP
      v_name := btrim(COALESCE(v_unit->>'name',''));
      IF length(v_name) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'Every room needs a name of 1 to 200 characters' USING ERRCODE = '22023';
      END IF;
      IF lower(v_name) = ANY(v_names) THEN
        RAISE EXCEPTION 'Duplicate room name in bulk upload: %', v_name USING ERRCODE = '23505';
      END IF;
      v_names := array_append(v_names, lower(v_name));
      v_unit_type := (v_unit->>'unit_type')::public.unit_type;
      IF COALESCE((v_unit->>'capacity')::integer, 1) NOT BETWEEN 1 AND 20
         OR COALESCE((v_unit->>'rent_kobo')::bigint, -1) <= 0
         OR COALESCE((v_unit->>'caution_fee_kobo')::bigint, 0) < 0
         OR COALESCE((v_unit->>'legal_fee_kobo')::bigint, 0) < 0 THEN
        RAISE EXCEPTION 'Invalid capacity or room pricing' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END LOOP;

  -- Detect duplicate levels and pre-existing active room names before inserts.
  IF (SELECT count(DISTINCT (value->>'level')::integer) FROM jsonb_array_elements(p_floors))
      <> v_floor_count THEN
    RAISE EXCEPTION 'Floor levels must be unique within this upload' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.floors f
    JOIN jsonb_array_elements(p_floors) x ON f.level = (x.value->>'level')::integer
    WHERE f.property_id = p_property_id
  ) THEN
    RAISE EXCEPTION 'One or more floor levels already exist for this property' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.units u
    WHERE u.property_id = p_property_id AND u.deleted_at IS NULL
      AND lower(u.name) = ANY(v_names)
  ) THEN
    RAISE EXCEPTION 'One or more room names already exist for this property' USING ERRCODE = '23505';
  END IF;

  FOR v_floor IN SELECT value FROM jsonb_array_elements(p_floors)
  LOOP
    INSERT INTO public.floors(property_id, label, level, description, position)
    VALUES (
      p_property_id,
      btrim(v_floor->>'label'),
      (v_floor->>'level')::integer,
      NULLIF(btrim(v_floor->>'description'),''),
      COALESCE((v_floor->>'position')::integer, 0)
    )
    RETURNING id INTO v_floor_id;

    v_created_floors := v_created_floors || jsonb_build_array(
      jsonb_build_object('id', v_floor_id, 'label', btrim(v_floor->>'label'), 'level', (v_floor->>'level')::integer)
    );

    FOR v_unit IN SELECT value FROM jsonb_array_elements(v_floor->'units')
    LOOP
      INSERT INTO public.units(
        property_id, floor_id, name, unit_type, capacity, rent_kobo,
        caution_fee_kobo, legal_fee_kobo, available_from, status
      ) VALUES (
        p_property_id,
        v_floor_id,
        btrim(v_unit->>'name'),
        (v_unit->>'unit_type')::public.unit_type,
        COALESCE((v_unit->>'capacity')::integer, 1),
        (v_unit->>'rent_kobo')::bigint,
        COALESCE((v_unit->>'caution_fee_kobo')::bigint, 0),
        COALESCE((v_unit->>'legal_fee_kobo')::bigint, 0),
        NULLIF(v_unit->>'available_from','')::date,
        'available'
      )
      RETURNING id INTO v_unit_id;
      v_created_units := v_created_units || jsonb_build_array(
        jsonb_build_object('id', v_unit_id, 'name', btrim(v_unit->>'name'), 'floor_id', v_floor_id)
      );
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'property_id', p_property_id,
    'floors_created', v_floor_count,
    'rooms_created', v_unit_count,
    'floors', v_created_floors,
    'rooms', v_created_units
  );
END;
$$;
COMMIT;
