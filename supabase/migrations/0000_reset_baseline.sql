-- NetLodge — Migration 0000: Reset Baseline
-- ---------------------------------------------------------------------------
-- Establishes the clean migration baseline for the NetLodge TEST database
-- (project ref: mmepornkpjfuvsmbzrlg) AFTER the controlled Phase 2 reset.
--
-- Context:
--   The legacy application schema (76 tables, 2 views, 54 enums, 99 functions,
--   36 triggers, 195 RLS policies) was retired on 2026-11-09. A full pg_dump
--   backup is preserved at docs/rebuild/backups/test_schema_pgdump.sql and is
--   restore-validated.
--
-- This migration:
--   1. Creates the standard Supabase migration-tracking schema + table
--      (supabase_migrations.schema_migrations) if it does not already exist.
--   2. Records this baseline (0000) as applied.
--
-- It does NOT create any application objects. The public schema is empty of
-- application objects by design. New architecture migrations (0001+) build the
-- new identity/authorization/marketplace schema on top of this baseline.
--
-- Idempotent: safe to re-run.
-- ---------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS supabase_migrations;

CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
    version     text PRIMARY KEY,
    statements  text,
    name        text,
    tags        text[] DEFAULT '{}'::text[]
);

INSERT INTO supabase_migrations.schema_migrations (version, name, statements, tags)
VALUES (
    '0000_reset_baseline',
    'reset_baseline',
    'Phase 2 controlled reset baseline; public schema empty of legacy application objects; Supabase infrastructure preserved.',
    ARRAY['baseline','reset']
)
ON CONFLICT (version) DO UPDATE SET
    statements = EXCLUDED.statements,
    tags       = EXCLUDED.tags;
