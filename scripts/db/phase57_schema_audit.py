"""Phase 5.7 §3 — Inspect new schema for property/unit/location/image tables."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print("TEST DB:", ident)
    with conn.cursor() as cur:
        tables = ['properties','units','property_images','unit_images',
                  'property_facilities','unit_facilities','property_ownerships',
                  'universities','states','cities','neighbourhoods','campuses']
        for t in tables:
            cur.execute("""
                select column_name, data_type, is_nullable, column_default
                from information_schema.columns
                where table_schema='public' and table_name=%s
                order by ordinal_position
            """, (t,))
            print(f"\n=== {t} ===")
            for c in cur.fetchall():
                print(f"  {c[0]:35s} {c[1]:25s} null={c[2]:3s} default={c[3]}")

        # RLS policies on these tables (for anon access)
        print("\n\n========== RLS POLICIES ==========")
        for t in tables:
            cur.execute("""
                select polname, polcmd, polroles::text,
                       pg_get_expr(polqual, polrelid)
                from pg_policy where polrelid = %s::regclass
                order by polname
            """, (f"public.{t}",))
            rows = cur.fetchall()
            print(f"\n--- {t} ({len(rows)} policies) ---")
            for r in rows:
                polcmd = {'r':'SELECT','a':'INSERT','w':'UPDATE','d':'DELETE','*':'ALL'}.get(r[1], r[1])
                print(f"  {r[0]:40s} cmd={polcmd} roles={r[2]}")
                print(f"    qual: {r[3]}")

        # Table grants to anon
        print("\n\n========== TABLE GRANTS ==========")
        cur.execute("""
            select grantee, table_name, privilege_type
            from information_schema.role_table_grants
            where table_schema='public'
            and grantee in ('anon','authenticated','service_role')
            and table_name in ('properties','units','property_images','unit_images',
                               'property_facilities','unit_facilities','property_ownerships',
                               'universities','states','cities','neighbourhoods','campuses')
            order by table_name, grantee, privilege_type
        """)
        for r in cur.fetchall():
            print(f"  {r[1]:30s} {r[0]:20s} {r[2]}")

        # Existing data counts
        print("\n\n========== ROW COUNTS ==========")
        for t in tables:
            cur.execute(f"select count(*) from public.{t}")
            print(f"  {t:30s} {cur.fetchone()[0]}")

        # Property status distribution
        print("\n--- property status distribution ---")
        cur.execute("select status, count(*) from public.properties group by status order by status")
        for r in cur.fetchall(): print(f"  {r[0]:30s} {r[1]}")

        # Unit status distribution
        print("\n--- unit status distribution ---")
        cur.execute("select status, count(*) from public.units group by status order by status")
        for r in cur.fetchall(): print(f"  {r[0]:30s} {r[1]}")

        # Check for slug columns
        print("\n--- slug columns? ---")
        cur.execute("""
            select table_name, column_name from information_schema.columns
            where table_schema='public' and column_name='slug'
            order by table_name
        """)
        for r in cur.fetchall(): print(f"  {r[0]}.{r[1]}")

        # Check existing public views
        print("\n--- public views (none expected, but check) ---")
        cur.execute("""
            select table_name from information_schema.views
            where table_schema='public' order by table_name
        """)
        for r in cur.fetchall(): print(f"  {r[0]}")

        # Cloudinary columns on images
        print("\n--- property_images full def ---")
        cur.execute("""
            select column_name, data_type from information_schema.columns
            where table_schema='public' and table_name='property_images'
            order by ordinal_position
        """)
        for r in cur.fetchall(): print(f"  {r[0]:30s} {r[1]}")
        print("\n--- unit_images full def ---")
        cur.execute("""
            select column_name, data_type from information_schema.columns
            where table_schema='public' and table_name='unit_images'
            order by ordinal_position
        """)
        for r in cur.fetchall(): print(f"  {r[0]:30s} {r[1]}")

    conn.close()

if __name__ == "__main__":
    main()
