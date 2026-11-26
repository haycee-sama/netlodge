-- ===========================================================================
-- NetLodge — Migration 0073: Phase 3 — Permission catalogue completion
-- ===========================================================================
-- Addresses the ~45% permission catalogue gap identified in the RBAC
-- blueprint audit. Inserts ~91 missing permission codes across 10 role
-- sets and maps them to the appropriate roles.
--
-- CRITICAL BUG FIX: student.reviews.update_own is used by the route
-- handler at src/app/api/v1/student/reviews/[id]/route.ts:27 but was
-- never inserted into public.permissions. has_permission() always
-- returned false for this code, so the review edit endpoint always
-- 403'd. This migration inserts it + maps it to the student role.
--
-- All inserts are idempotent (ON CONFLICT DO NOTHING). Existing
-- permissions and role_permissions rows are preserved.
-- TEST-only. No production resources touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Insert all missing permission codes
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 2. Map permissions to roles
-- ---------------------------------------------------------------------------
-- Each mapping is idempotent (ON CONFLICT DO NOTHING on role_permissions
-- composite PK). Mappings follow the blueprint's per-role permission lists
-- (sections 3-12). Super_admin inherits ALL admin.* permissions. Root_admin
-- inherits everything super_admin has.
-- ---------------------------------------------------------------------------

-- Student permissions

-- Landlord permissions

-- Agent permissions

-- Support Admin permissions

-- Operations Admin permissions

-- Verification Officer permissions

-- Finance Admin permissions

-- Risk/Fraud Admin permissions

-- Super Admin permissions (inherits all admin.* + all domain read/review)

-- Root Admin inherits everything super_admin has (break-glass)

-- Done.

-- [PHASE 10 WORKSTREAM C 2026-11-26] The following application-data INSERT
-- statements were removed from this migration and relocated:
--   CATALOGUE (11 INSERTs, tables: public.permissions, public.role_permissions) → supabase/bootstrap/reference_data.sql
-- The schema DDL in this migration is unchanged. See Phase 10 report.

