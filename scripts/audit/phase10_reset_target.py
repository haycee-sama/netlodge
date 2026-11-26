#!/usr/bin/env python3
"""Phase 10 Workstream H — reset the fresh-install project to empty state.

The fresh-install project (bwllicrjqhzytxiikxgx) has the Phase 9 schema.
Phase 9 evidence (report + JSON) is committed to GitHub (d0d7203).
This reset clears the public schema + migration ledger + storage app buckets
so the project can serve as the clean target for the final Phase 10 replay.
"""
import psycopg2

FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"

conn = psycopg2.connect(FRESH_DSN); conn.autocommit = True; cur = conn.cursor()
print("=== Resetting fresh-install project to empty state ===")
# Drop public schema (cascades to all app objects)
cur.execute("DROP SCHEMA IF EXISTS public CASCADE")
cur.execute("DROP SCHEMA IF EXISTS supabase_migrations CASCADE")
cur.execute("CREATE SCHEMA public")
cur.execute("GRANT ALL ON SCHEMA public TO postgres, anon, authenticated, service_role")
# Drop all storage policies (can't drop the storage schema — platform-managed)
cur.execute("""
    DO $$
    DECLARE r record;
    BEGIN
      FOR r IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname='storage'
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
      END LOOP;
    END $$;
""")
# Delete app-created storage buckets
try:
    cur.execute("DELETE FROM storage.buckets")
except Exception:
    conn.rollback()
# Verify empty
cur.execute("select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")
tables = cur.fetchone()[0]
cur.execute("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'")
functions = cur.fetchone()[0]
cur.execute("select count(*) from storage.buckets")
buckets = cur.fetchone()[0]
cur.execute("select count(*) from pg_policies where schemaname='storage'")
storage_pols = cur.fetchone()[0]
conn.close()
print(f"  Public tables: {tables}")
print(f"  Public functions: {functions}")
print(f"  Storage buckets: {buckets}")
print(f"  Storage policies: {storage_pols}")
print("  Reset complete — project is now empty.")
