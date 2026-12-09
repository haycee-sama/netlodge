-- Enforce the attachment count under concurrency by serializing inserts on the
-- parent maintenance request. The trigger helper is private and not API-exposed.
CREATE OR REPLACE FUNCTION private.enforce_maintenance_attachment_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE v_existing_count integer;
BEGIN
  PERFORM 1 FROM public.maintenance_requests WHERE id = NEW.request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Maintenance request not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*) INTO v_existing_count
  FROM public.maintenance_attachments
  WHERE request_id = NEW.request_id;

  IF v_existing_count >= 10 THEN
    RAISE EXCEPTION 'Maximum 10 attachments per maintenance request' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.enforce_maintenance_attachment_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS maintenance_attachment_limit_guard ON public.maintenance_attachments;
CREATE TRIGGER maintenance_attachment_limit_guard
BEFORE INSERT ON public.maintenance_attachments
FOR EACH ROW EXECUTE FUNCTION private.enforce_maintenance_attachment_limit();
COMMENT ON FUNCTION private.enforce_maintenance_attachment_limit() IS
  'Private trigger guard: locks the maintenance request row and enforces the ten-attachment cap under concurrent inserts.';
