-- Phase 3A.5: private Cloudinary metadata for maintenance evidence.
CREATE TABLE public.maintenance_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.maintenance_requests(id) ON DELETE RESTRICT,
  uploaded_by_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  cloudinary_public_id text NOT NULL UNIQUE CHECK (cloudinary_public_id LIKE 'netlodge/maintenance/%'),
  original_filename text NOT NULL CHECK (length(btrim(original_filename)) BETWEEN 1 AND 255),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','application/pdf','text/plain')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  resource_type text NOT NULL DEFAULT 'auto' CHECK (resource_type IN ('image','raw','auto')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX maintenance_attachments_request_created_idx
  ON public.maintenance_attachments(request_id,created_at);
ALTER TABLE public.maintenance_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_attachments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.maintenance_attachments FROM anon,authenticated;
GRANT SELECT,INSERT ON public.maintenance_attachments TO authenticated;
CREATE POLICY maintenance_attachments_select_authorized ON public.maintenance_attachments
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.maintenance_requests r
    WHERE r.id=request_id AND (
      r.requester_profile_id=public.self_profile_id()
      OR public.owns_property(public.self_profile_id(),r.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(),r.property_id,'agent.maintenance.read_assigned')
    )
  )
);
CREATE POLICY maintenance_attachments_insert_authorized ON public.maintenance_attachments
FOR INSERT TO authenticated WITH CHECK (
  uploaded_by_profile_id=public.self_profile_id()
  AND EXISTS (
    SELECT 1 FROM public.maintenance_requests r
    WHERE r.id=request_id AND (
      r.requester_profile_id=public.self_profile_id()
      OR public.owns_property(public.self_profile_id(),r.property_id)
      OR public.has_agent_assignment_permission(public.self_profile_id(),r.property_id,'agent.maintenance.update_assigned')
    )
  )
);
COMMENT ON TABLE public.maintenance_attachments IS
  'Private Cloudinary attachment metadata. Asset paths are server-generated under the maintenance request and uploader IDs; direct row updates/deletes are forbidden.';
