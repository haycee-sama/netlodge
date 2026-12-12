-- Allow authenticated users to read the role catalogue entry for roles
-- already actively assigned to their own NetLodge profile. Non-assignable
-- staff roles remain hidden from public role discovery.
DROP POLICY IF EXISTS roles_select_auth ON public.roles;

CREATE POLICY roles_select_auth
ON public.roles
FOR SELECT
TO authenticated
USING (
  is_assignable_via_api
  OR has_permission(self_profile_id(), 'admin.users.read_all'::text)
  OR EXISTS (
    SELECT 1
    FROM public.user_roles AS own_assignment
    WHERE own_assignment.role_id = roles.id
      AND own_assignment.user_id = self_profile_id()
      AND own_assignment.status = 'active'
  )
);
