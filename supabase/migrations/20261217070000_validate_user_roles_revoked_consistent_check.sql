-- Validate the revoked-role consistency constraint after TEST confirmed zero violations.
-- Validation does not rewrite existing rows; it verifies the already-enforced check
-- against historical rows and keeps future writes protected.
alter table public.user_roles
  validate constraint user_roles_revoked_consistent_check;
