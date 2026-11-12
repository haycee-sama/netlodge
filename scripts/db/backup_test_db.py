"""Export a recoverable backup of the TEST database public schema + seed data.

Outputs two files under docs/rebuild/backups/:
  test_schema_backup.sql   - reconstructable DDL (tables, enums, functions,
                             triggers, policies, grants, indexes)
  test_seed_backup.sql     - INSERT statements for marketplace seed data
                             (universities, neighbourhoods, platform_settings)
                             so the new schema can be re-seeded.

Non-destructive (read-only against TEST). Refuses to run unless the connected
DB is the authorized TEST project.
"""
import sys, os, datetime, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

OUT_DIR = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "docs", "rebuild", "backups"))


def header(title):
    return f"\n-- {'='*70}\n-- {title}\n-- {'='*70}\n"


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    conn = db_connect.connect(); conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    ts = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    cur = conn.cursor()

    sql = []
    sql.append(f"-- NetLodge TEST database schema backup")
    sql.append(f"-- Project ref: {ident['project_ref']}")
    sql.append(f"-- Database: {ident['database']}  User: {ident['user']}")
    sql.append(f"-- Generated: {ts} (UTC)")
    sql.append(f"-- Purpose: recoverable snapshot BEFORE controlled reset.")
    sql.append(f"-- NOTE: this is a logical backup reconstructed from catalogs;")
    sql.append(f"--       it captures structure, not necessarily perfect DDL.")
    sql.append("SET session_replication_role = 'replica'; -- defer FKs on restore")

    # 1. Enums
    sql.append(header("ENUM TYPES"))
    cur.execute("""
        select t.typname, string_agg(''''||e.enumlabel||'''', ', ' order by e.enumsortorder)
        from pg_type t join pg_enum e on e.enumtypid=t.oid
        join pg_namespace n on n.oid=t.typnamespace
        where n.nspname='public' group by t.typname order by 1;
    """)
    for name, labels in cur.fetchall():
        sql.append(f"CREATE TYPE public.{name} AS ENUM ({labels});")

    # 2. Tables (columns + constraints + indexes)
    sql.append(header("TABLES (columns)"))
    cur.execute("""
        select table_name from information_schema.tables
        where table_schema='public' and table_type='BASE TABLE' order by 1;
    """)
    tables = [r[0] for r in cur.fetchall()]
    for tbl in tables:
        sql.append(f"\n-- Table: public.{tbl}")
        cur.execute("""
            select column_name, data_type, udt_name, character_maximum_length,
                   is_nullable, column_default
            from information_schema.columns
            where table_schema='public' and table_name=%s
            order by ordinal_position;
        """, (tbl,))
        cols = cur.fetchall()
        col_lines = []
        for cname, dtype, udt, clen, nullable, default in cols:
            t = dtype
            if dtype == 'USER-DEFINED':
                t = udt
            if dtype in ('character varying','character') and clen:
                t = f"{dtype}({clen})"
            line = f"  {cname} {t}"
            if nullable == 'NO':
                line += " NOT NULL"
            if default:
                line += f" DEFAULT {default}"
            col_lines.append(line)
        sql.append(f"-- CREATE TABLE public.{tbl} (\n" + ",\n".join(col_lines) + "\n-- );")

    # 3. Primary keys, foreign keys, unique constraints
    sql.append(header("CONSTRAINTS (PK / FK / UNIQUE)"))
    cur.execute("""
        select conrelid::regclass as tbl, conname, contype,
               pg_get_constraintdef(con.oid)
        from pg_constraint con join pg_namespace n on n.oid=connamespace
        where n.nspname='public' order by conrelid::regclass::text, conname;
    """)
    for tbl, name, ctype, defn in cur.fetchall():
        sql.append(f"-- {tbl}: {name} [{ctype}] -> {defn}")

    # 4. Indexes
    sql.append(header("INDEXES"))
    cur.execute("""
        select schemaname, tablename, indexname, indexdef
        from pg_indexes where schemaname='public' order by tablename, indexname;
    """)
    for s,t,i,defn in cur.fetchall():
        sql.append(f"-- {t}.{i}: {defn}")

    # 5. Functions (full definitions)
    sql.append(header("FUNCTIONS"))
    cur.execute("""
        select n.nspname, p.proname, pg_get_functiondef(p.oid)
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' order by p.proname;
    """)
    for nsp, name, defn in cur.fetchall():
        sql.append(defn.rstrip() + "\n")

    # 6. Triggers
    sql.append(header("TRIGGERS"))
    cur.execute("""
        select pg_get_triggerdef(oid) from pg_trigger
        where not tgisinternal and tgrelid in
        (select oid from pg_class where relnamespace='public'::regnamespace)
        order by tgrelid::regclass::text;
    """)
    for (d,) in cur.fetchall():
        sql.append(d + ";")

    # 7. RLS policies
    sql.append(header("RLS POLICIES"))
    cur.execute("""
        select schemaname, tablename, policyname, permissive, roles,
               cmd, qual, with_check
        from pg_policies where schemaname='public'
        order by tablename, policyname;
    """)
    for s,t,p,perm,roles,cmd,qual,wc in cur.fetchall():
        sql.append(f"-- POLICY {p} ON {t} FOR {cmd} TO {roles}")
        if qual: sql.append(f"--   USING ({qual})")
        if wc:   sql.append(f"--   WITH CHECK ({wc})")

    # 8. Grants
    sql.append(header("GRANTS"))
    cur.execute("""
        select grantee, table_name, privilege_type
        from information_schema.role_table_grants
        where table_schema='public' order by table_name, grantee, privilege_type;
    """)
    for g,t,p in cur.fetchall():
        sql.append(f"-- GRANT {p} ON public.{t} TO {g};")

    schema_path = os.path.join(OUT_DIR, "test_schema_backup.sql")
    with open(schema_path, "w") as f:
        f.write("\n".join(sql))
    print(f"Wrote schema backup: {schema_path}  ({len(sql)} blocks)")

    # 9. Seed data for marketplace re-seed
    seed = []
    seed.append(f"-- NetLodge TEST seed data backup ({ts})")
    for tbl in ("universities", "neighbourhoods", "platform_settings"):
        try:
            cur.execute(f"select * from public.{tbl};")
            cols = [d[0] for d in cur.description]
            rows = cur.fetchall()
            seed.append(f"\n-- {tbl}: {len(rows)} rows, columns: {cols}")
            for r in rows:
                vals = []
                for v in r:
                    if v is None: vals.append("NULL")
                    elif isinstance(v, (int, float)): vals.append(str(v))
                    else: vals.append("'" + str(v).replace("'", "''") + "'")
                seed.append(
                    f"INSERT INTO public.{tbl} ({', '.join(cols)}) VALUES "
                    f"({', '.join(vals)});"
                )
        except Exception as e:
            seed.append(f"-- (skipped {tbl}: {e})")

    seed_path = os.path.join(OUT_DIR, "test_seed_backup.sql")
    with open(seed_path, "w") as f:
        f.write("\n".join(seed))
    print(f"Wrote seed backup: {seed_path}")

    # 10. Machine-readable inventory summary
    summary = {
        "project_ref": ident["project_ref"],
        "database": ident["database"],
        "generated_at": ts,
        "counts": {
            "tables": len(tables),
            "enums": cur.execute("select count(*) from pg_type t join pg_namespace n on n.oid=t.typnamespace join pg_enum e on e.enumtypid=t.oid where n.nspname='public';") or cur.fetchone()[0],
        },
    }
    # recompute enum count safely
    cur.execute("select count(distinct t.typname) from pg_type t join pg_namespace n on n.oid=t.typnamespace join pg_enum e on e.enumtypid=t.oid where n.nspname='public';")
    summary["counts"]["enums"] = cur.fetchone()[0]
    cur.execute("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public';")
    summary["counts"]["functions"] = cur.fetchone()[0]
    cur.execute("select count(*) from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace);")
    summary["counts"]["triggers"] = cur.fetchone()[0]
    cur.execute("select count(*) from pg_policies where schemaname='public';")
    summary["counts"]["policies"] = cur.fetchone()[0]
    cur.execute("select id, name, public from storage.buckets order by name;")
    summary["storage_buckets"] = [list(r) for r in cur.fetchall()]
    inv_path = os.path.join(OUT_DIR, "test_inventory.json")
    with open(inv_path, "w") as f:
        json.dump(summary, f, indent=2)
    print(f"Wrote inventory: {inv_path}")
    print(json.dumps(summary, indent=2))
    conn.close()


if __name__ == "__main__":
    main()
