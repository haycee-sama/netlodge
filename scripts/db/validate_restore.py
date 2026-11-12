"""Restore-validate the pg_dump backup into a disposable local PostgreSQL 17
instance and compare object counts against the live TEST database.

Steps:
  1. initdb + start a local PG 17 cluster (from postgresql_binaries) on a
     unix socket + port 5433.
  2. Create a fresh 'netlodge_restore' database.
  3. Install uuid-ossp + pgcrypto extensions (the dump references them).
  4. Restore docs/rebuild/backups/test_schema_pgdump.sql with ON_ERROR_STOP=0.
  5. Count restored objects (tables, enums, functions, triggers, policies,
     constraints, indexes, views) and compare to the authoritative inventory
     of the live TEST DB.
  6. Classify any restore errors (e.g. FKs to auth.users, which legitimately
     do not exist in a standalone restore).

Outputs a report to stdout and writes docs/rebuild/backups/restore_report.json.
Does NOT touch PROD. Does NOT touch the live TEST DB (read-only comparison).
"""
import os, sys, json, subprocess, time, tempfile, signal

PGBIN = ("/home/z/.venv/lib/python3.12/site-packages/postgresql_binaries/"
         "postgresql-17.11.0-x86_64-unknown-linux-gnu/bin")
DUMP = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..",
                                   "docs", "rebuild", "backups",
                                   "test_schema_pgdump.sql"))
INV = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..",
                                  "docs", "rebuild", "backups",
                                  "test_inventory.json"))
REPORT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..",
                                     "docs", "rebuild", "backups",
                                     "restore_report.json"))

PGDATA = "/tmp/pg17restore"
SOCKDIR = "/tmp"
PORT = "5433"
DBNAME = "netlodge_restore"


def run(cmd, env=None, check=False, capture=True, timeout=120):
    e = dict(os.environ); 
    if env: e.update(env)
    r = subprocess.run(cmd, env=e, capture_output=capture, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError(f"cmd failed: {' '.join(cmd)}\nstderr:{r.stderr[-2000:]}")
    return r


def psql(sql, capture=True):
    return run([f"{PGBIN}/psql", "-h", SOCKDIR, "-p", PORT, "-U", "postgres",
                "-d", DBNAME, "-v", "ON_ERROR_STOP=1", "-c", sql],
               capture=capture)


def main():
    report = {"pg_bin": PGBIN, "dump_file": DUMP}

    # 1. initdb (fresh)
    if os.path.exists(PGDATA):
        run([f"{PGBIN}/pg_ctl", "stop", "-D", PGDATA, "-m", "immediate"],
            timeout=30)
        import shutil; shutil.rmtree(PGDATA, ignore_errors=True)
    os.makedirs(PGDATA, exist_ok=True)
    run([f"{PGBIN}/initdb", "-D", PGDATA, "--auth=trust",
         "--username=postgres"], check=True, timeout=90)
    report["initdb"] = "ok"

    # 2. start postgres DIRECTLY (pg_ctl -w hangs in this sandbox). Poll pg_isready.
    logf = open("/tmp/pg17.log", "w")
    proc = subprocess.Popen(
        [f"{PGBIN}/postgres", "-D", PGDATA, "-p", PORT,
         "-c", "listen_addresses=", "-c", f"unix_socket_directories={SOCKDIR}"],
        stdout=logf, stderr=subprocess.STDOUT)
    report["postgres_pid"] = proc.pid
    ready = False
    for _ in range(40):
        r = run([f"{PGBIN}/pg_isready", "-h", SOCKDIR, "-p", PORT], timeout=10)
        if "accepting connections" in r.stdout:
            ready = True; break
        time.sleep(1)
    if not ready:
        # show log tail for diagnosis
        logf.flush()
        raise RuntimeError("local PG17 did not become ready; log:\n" +
                           open("/tmp/pg17.log").read()[-1500:])
    report["server_start"] = "ok"
    print("Local PG17 started (pid", proc.pid, ") on", SOCKDIR, "port", PORT)

    # 3. create db + Supabase-compatible stubs (extensions schema, auth schema,
    #    Supabase roles) so the dump restores into a non-Supabase PG instance.
    run([f"{PGBIN}/createdb", "-h", SOCKDIR, "-p", PORT, "-U", "postgres", DBNAME],
        check=True)
    # Supabase installs extensions into an `extensions` schema. The dump uses
    # extensions.uuid_generate_v4() for DEFAULT values. Install pgcrypto (which
    # provides gen_random_uuid) and expose a stub extensions.uuid_generate_v4().
    psql("CREATE SCHEMA IF NOT EXISTS extensions;")
    psql("CREATE EXTENSION IF NOT EXISTS pgcrypto;")
    psql('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";')
    psql("CREATE OR REPLACE FUNCTION extensions.uuid_generate_v4() RETURNS uuid "
         "LANGUAGE sql AS $$ SELECT gen_random_uuid() $$;")
    # Supabase-defined roles referenced by GRANTs and RLS policies.
    psql("CREATE ROLE anon;")
    psql("CREATE ROLE authenticated;")
    psql("CREATE ROLE service_role;")
    # Stub the Supabase auth schema (auth.uid(), auth.role(), auth.users(id))
    # so function defaults and FK references resolve in a non-Supabase restore.
    psql("CREATE SCHEMA IF NOT EXISTS auth;")
    psql("CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);")
    psql("CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid "
         "LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;")
    psql("CREATE OR REPLACE FUNCTION auth.role() RETURNS text "
         "LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;")
    report["stubs_installed"] = ["extensions schema", "pgcrypto", "uuid-ossp",
                                 "extensions.uuid_generate_v4 stub",
                                 "roles: anon/authenticated/service_role",
                                 "auth schema", "auth.users stub",
                                 "auth.uid()", "auth.role()"]

    # 4. restore dump (continue on error)
    r = run([f"{PGBIN}/psql", "-h", SOCKDIR, "-p", PORT, "-U", "postgres",
             "-d", DBNAME, "-v", "ON_ERROR_STOP=0", "-q", "-f", DUMP],
            timeout=180)
    restore_log = (r.stdout or "") + (r.stderr or "")
    open(os.path.join(os.path.dirname(REPORT), "restore_log.txt"), "w").write(restore_log)
    errors = [ln for ln in restore_log.splitlines() if "ERROR:" in ln]
    report["restore_errors_count"] = len(errors)
    report["restore_errors_sample"] = errors[:25]
    # classify errors
    auth_fk_errors = [e for e in errors if "auth.users" in e or "schema auth" in e]
    other_errors = [e for e in errors if e not in auth_fk_errors]
    report["restore_errors_auth_fk"] = len(auth_fk_errors)
    report["restore_errors_other"] = len(other_errors)
    report["restore_errors_other_sample"] = other_errors[:10]

    # 5. count restored objects
    def q(sql):
        r = psql(sql)
        # parse psql output: skip header/footer
        lines = [l for l in r.stdout.splitlines() if l.strip() and not l.startswith('(') and l.strip() != '']
        return lines
    def q1(sql):
        r = psql(sql + ";")
        # last numeric token
        for tok in r.stdout.split():
            if tok.isdigit(): return int(tok)
        return None

    counts = {}
    counts["base_tables"] = q1("SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'")
    counts["views"] = q1("SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='VIEW'")
    counts["enums"] = q1("SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype='e'")
    counts["functions"] = q1("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'")
    counts["triggers"] = q1("SELECT count(*) FROM information_schema.triggers WHERE event_object_schema='public'")
    counts["policies"] = q1("SELECT count(*) FROM pg_policies WHERE schemaname='public'")
    counts["indexes"] = q1("SELECT count(*) FROM pg_indexes WHERE schemaname='public'")
    counts["pk_constraints"] = q1("SELECT count(*) FROM pg_constraint con JOIN pg_namespace n ON n.oid=connamespace WHERE n.nspname='public' AND con.contype='p'")
    counts["fk_constraints"] = q1("SELECT count(*) FROM pg_constraint con JOIN pg_namespace n ON n.oid=connamespace WHERE n.nspname='public' AND con.contype='f'")
    counts["unique_constraints"] = q1("SELECT count(*) FROM pg_constraint con JOIN pg_namespace n ON n.oid=connamespace WHERE n.nspname='public' AND con.contype='u'")
    counts["check_constraints"] = q1("SELECT count(*) FROM pg_constraint con JOIN pg_namespace n ON n.oid=connamespace WHERE n.nspname='public' AND con.contype='c'")
    counts["rls_enabled_tables"] = q1("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity")
    report["restored_counts"] = counts

    # 6. compare to live inventory
    inv = json.load(open(INV))
    live = inv["counts"]
    live_map = {
        "base_tables": live["public_base_tables"],
        "views": live["public_views"],
        "enums": live["public_enums"],
        "functions": live["public_functions_and_procedures"],
        "triggers": live["public_triggers"],
        "policies": live["public_rls_policies"],
        "indexes": live["public_indexes"],
        "pk_constraints": live["public_pk_constraints"],
        "fk_constraints": live["public_fk_constraints"],
        "unique_constraints": live["public_unique_constraints"],
        "check_constraints": live["public_check_constraints"],
        "rls_enabled_tables": live["public_rls_enabled_tables"],
    }
    report["live_counts"] = live_map
    comparison = {}
    for k in live_map:
        lv = live_map[k]; rv = counts.get(k)
        comparison[k] = {"live": lv, "restored": rv, "match": (lv == rv)}
    report["comparison"] = comparison
    all_match = all(c["match"] for c in comparison.values())
    report["structural_match"] = all_match

    # also verify functions are actually defined (not just counted) — pick a known one
    fn_check = q1("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_booking'")
    report["sample_function_create_booking_restored"] = fn_check

    print(json.dumps({"restored_counts": counts, "live_counts": live_map,
                      "structural_match": all_match,
                      "restore_errors_total": len(errors),
                      "restore_errors_auth_fk": len(auth_fk_errors),
                      "restore_errors_other": len(other_errors)}, indent=2))

    json.dump(report, open(REPORT, "w"), indent=2)
    print(f"\nWrote restore report: {REPORT}")

    # stop local server (terminate the postgres process we started)
    try:
        proc.terminate()
        proc.wait(timeout=30)
    except Exception:
        proc.kill()
    print("Local PG17 stopped.")


if __name__ == "__main__":
    main()
