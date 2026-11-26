#!/usr/bin/env python3
"""Phase 1 Audit — Tasks 8 + 9 gatherer (retry after fixing bugs).

Task 8: Database grants & privilege matrix (table, schema, default, sequence,
        function grants + BYPASSRLS roles).
Task 9: Function, trigger & RPC security (SECURITY DEFINER, search_path,
        EXECUTE grants, dynamic SQL sniff).

Output files:
  /home/z/my-project/download/audit_evidence/task8_grants.json
  /home/z/my-project/download/audit_evidence/task9_functions.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def write(name, data):
    path = f"/home/z/my-project/download/audit_evidence/{name}.json"
    with open(path, 'w') as f:
        json.dump(data, f, indent=2, default=str)
    print(f"  Wrote {path}")


def task8_grants(cur):
    out = {}
    # Table-level grants
    out["table_grants"] = q(cur, """
        select table_schema, table_name, grantee, privilege_type, is_grantable
        from information_schema.role_table_grants
        where table_schema = 'public'
        order by table_name, grantee, privilege_type
    """)

    # Schema-level grants via aclexplode
    out["schema_grants"] = q(cur, """
        select n.nspname as schema_name,
               (select rolname from pg_roles where oid = n.nspowner) as owner,
               (select rolname from pg_roles where oid = acl.grantee) as grantee,
               acl.privilege_type, acl.is_grantable
        from pg_namespace n,
             lateral aclexplode(n.nspacl) as acl
        where n.nspname = 'public'
        order by grantee, privilege_type
    """)

    # Default privileges
    out["default_privileges"] = q(cur, """
        select (select rolname from pg_roles where oid = da.defaclrole) as grantor_role,
               da.defaclobjtype as object_type_code,
               case da.defaclobjtype
                  when 'r' then 'TABLE'
                  when 'S' then 'SEQUENCE'
                  when 'f' then 'FUNCTION'
                  when 'T' then 'TYPE'
                  when 'n' then 'SCHEMA'
                  else da.defaclobjtype::text
               end as object_type,
               n.nspname as target_schema,
               (select rolname from pg_roles where oid = acl.grantee) as grantee,
               acl.privilege_type, acl.is_grantable
        from pg_default_acl da
        left join pg_namespace n on n.oid = da.defaclnamespace
        cross join lateral aclexplode(da.defaclacl) as acl
        order by object_type, grantee
    """)

    # Sequence grants — query pg_class with ACL explode (more reliable)
    out["sequence_grants"] = q(cur, """
        select n.nspname as schema,
               c.relname as sequence_name,
               (select rolname from pg_roles where oid = acl.grantee) as grantee,
               acl.privilege_type, acl.is_grantable
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace,
             lateral aclexplode(c.relacl) as acl
        where c.relkind = 'S' and n.nspname = 'public'
        order by c.relname, grantee
    """)

    # Function execution grants (excluding PUBLIC grants we'll catch separately)
    out["function_grants"] = q(cur, """
        select n.nspname as schema,
               p.proname as function_name,
               pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer,
               (select rolname from pg_roles where oid = acl.grantee) as grantee,
               acl.privilege_type, acl.is_grantable
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace,
             lateral aclexplode(p.proacl) as acl
        where n.nspname = 'public'
        order by p.proname, grantee
    """)

    # Roles with BYPASSRLS / SUPERUSER
    out["bypass_rls_roles"] = q(cur, """
        select rolname, rolcanlogin, rolsuper, rolbypassrls
        from pg_roles
        where (rolbypassrls or rolsuper) and rolname not like 'pg_%'
        order by rolname
    """)

    # Summary counts
    out["summary"] = {
        "total_table_grants": len(out["table_grants"]),
        "total_function_grants": len(out["function_grants"]),
        "total_sequence_grants": len(out["sequence_grants"]),
        "bypass_rls_role_count": len(out["bypass_rls_roles"]),
    }

    write("task8_grants", out)
    return out


def task9_functions(cur):
    out = {}
    # All functions in public schema with security + search_path attributes
    out["functions"] = q(cur, """
        select n.nspname as schema,
               p.proname as name,
               pg_get_function_identity_arguments(p.oid) as args,
               pg_get_function_result(p.oid) as return_type,
               l.lanname as language,
               p.prosecdef as security_definer,
               p.proleakproof as leakproof,
               case when p.proconfig is null then null
                    else array(select s from unnest(p.proconfig) as s) end as set_configs,
               case when p.proconfig is null then 'NONE'
                    else (select replace(s, 'search_path=', '')
                          from unnest(p.proconfig) as s
                          where s like 'search_path=%' limit 1) end as search_path,
               p.prokind as kind,
               p.oid::text as proc_oid,
               null as body  -- fetched separately
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        join pg_language l on l.oid = p.prolang
        where n.nspname = 'public'
        order by p.proname
    """)

    # Fetch body separately, tolerating the min(citext) aggregate-shadow issue
    for fn in out["functions"]:
        if fn["name"] in ("min","max","avg","count","sum","stddev","variance",
                          "array_agg","string_agg","bool_or","bool_and","every"):
            fn["body"] = "SKIPPED — function name shadows a built-in aggregate; pg_get_functiondef refuses to format it."
            continue
        try:
            cur.execute("select pg_get_functiondef(%s::oid)", (fn["proc_oid"],))
            row = cur.fetchone()
            fn["body"] = row[0] if row else None
        except Exception as e:
            cur.connection.rollback()
            fn["body"] = f"FETCH FAILED: {e}"

    # SECURITY DEFINER summary (computed from functions list, no SQL needed)
    sd = [f for f in out["functions"] if f["security_definer"]]
    out["security_definer_count"] = [{
        "total": len(out["functions"]),
        "definer_count": len(sd),
        "definer_without_search_path": sum(1 for f in sd if not f["search_path"] or f["search_path"] == "NONE"),
    }]

    # Dynamic SQL usage (EXECUTE / format with %s) — use oid to avoid name shadows
    out["dynamic_sql_functions"] = []
    for fn in out["functions"]:
        body = fn.get("body") or ""
        if not isinstance(body, str) or body.startswith("SKIPPED") or body.startswith("FETCH FAILED"):
            continue
        if "execute" in body.lower() or "format(" in body.lower():
            out["dynamic_sql_functions"].append({
                "name": fn["name"],
                "args": fn["args"],
                "security_definer": fn["security_definer"],
                "execute_count": body.lower().count("execute"),
                "format_count": body.lower().count("format("),
            })

    # Triggers in public schema (with full definition)
    out["triggers"] = q(cur, """
        select n.nspname as schema,
               c.relname as table_name,
               t.tgname as trigger_name,
               pg_get_triggerdef(t.oid) as definition,
               t.tgenabled as enabled
        from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and not t.tgisinternal
        order by c.relname, t.tgname
    """)

    # Summary
    out["summary"] = {
        "total_functions": len(out["functions"]),
        "security_definer": out["security_definer_count"][0]["definer_count"] if out["security_definer_count"] else 0,
        "definer_without_search_path": out["security_definer_count"][0]["definer_without_search_path"] if out["security_definer_count"] else 0,
        "total_triggers": len(out["triggers"]),
        "dynamic_sql_functions": len(out["dynamic_sql_functions"]),
    }

    write("task9_functions", out)
    return out


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")

    r8 = task8_grants(cur)
    print(f"  Task 8: {r8['summary']}")

    r9 = task9_functions(cur)
    print(f"  Task 9: {r9['summary']}")

    conn.close()


if __name__ == "__main__":
    main()
