-- NetLodge migration 0142: secure ticket attachment registration and storage RLS.
-- The storage policy no longer calls an internal-only helper; it relies on the
-- participant-scoped RLS policy on public.ticket_attachments.

BEGIN;

DROP POLICY IF EXISTS ticket_attachments_read_participant ON storage.objects;
CREATE POLICY ticket_attachments_read_participant
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'ticket-attachments'
  AND EXISTS (
    SELECT 1 FROM public.ticket_attachments ta
    WHERE ta.storage_path = objects.name
  )
);

CREATE OR REPLACE FUNCTION public.register_ticket_attachment(
  p_ticket_id uuid,
  p_storage_path text,
  p_file_name text,
  p_content_type text,
  p_size_bytes integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'storage'
AS $function$
DECLARE
  v_actor uuid;
  v_ticket public.support_tickets;
  v_attach_id uuid;
  v_is_staff boolean;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found'; END IF;

  v_is_staff := public.has_permission(v_actor, 'support.tickets.read')
               OR public.has_permission(v_actor, 'support.tickets.manage_all');

  IF v_ticket.requester_id <> v_actor
     AND v_ticket.assigned_to <> v_actor
     AND NOT v_is_staff THEN
    RAISE EXCEPTION 'Not authorized to attach to this ticket' USING ERRCODE = '42501';
  END IF;

  IF p_storage_path IS NULL OR btrim(p_storage_path) = '' THEN RAISE EXCEPTION 'Storage path required'; END IF;
  IF length(p_storage_path) > 500 THEN RAISE EXCEPTION 'Storage path too long'; END IF;
  IF p_file_name IS NULL OR btrim(p_file_name) = '' THEN RAISE EXCEPTION 'File name required'; END IF;
  IF length(p_file_name) > 255 THEN RAISE EXCEPTION 'File name too long'; END IF;
  IF p_content_type IS NULL OR btrim(p_content_type) = '' THEN RAISE EXCEPTION 'Content type required'; END IF;
  IF length(p_content_type) > 100 THEN RAISE EXCEPTION 'Content type too long'; END IF;
  IF p_size_bytes IS NULL OR p_size_bytes <= 0 OR p_size_bytes > 10485760 THEN
    RAISE EXCEPTION 'Invalid file size (max 10MB)';
  END IF;

  IF p_content_type IN (
    'application/x-executable', 'application/x-msdownload',
    'text/html', 'text/javascript', 'application/javascript'
  ) OR p_content_type LIKE 'application/x-%' THEN
    RAISE EXCEPTION 'File type not allowed';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects so
    WHERE so.bucket_id = 'ticket-attachments'
      AND so.name = p_storage_path
      AND so.owner = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Storage object not found or not uploaded by current user'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.ticket_attachments (
    ticket_id, uploaded_by, storage_path, file_name, content_type, size_bytes
  )
  VALUES (p_ticket_id, v_actor, p_storage_path, p_file_name, p_content_type, p_size_bytes)
  RETURNING id INTO v_attach_id;

  UPDATE public.support_tickets SET updated_at = now() WHERE id = p_ticket_id;

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  VALUES (
    'support.ticket.responded', v_actor, 'support_ticket', p_ticket_id, 'info',
    jsonb_build_object('attachment_id', v_attach_id, 'file_name', p_file_name, 'action', 'attachment_added')
  );

  RETURN v_attach_id;
END;
$function$;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r
JOIN public.permissions p ON p.code = 'support.tickets.read'
WHERE r.name = 'support_admin'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r
JOIN public.permissions p ON p.code = 'support.tickets.update'
WHERE r.name = 'support_supervisor'
ON CONFLICT DO NOTHING;

COMMIT;
