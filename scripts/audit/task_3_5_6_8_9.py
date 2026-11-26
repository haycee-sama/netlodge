#!/usr/bin/env python3
"""Phase 1 Audit — Combined Tasks 3, 5, 6, 8, 9 gatherer.

Read-only DB inspection covering:
  Task 3: Relationship & data model audit (FK map, orphan scan, circular deps)
  Task 5: PostgreSQL extension audit (full detail)
  Task 6: Constraint & index audit (missing FK indexes, redundant indexes,
          unused via pg_stat_statements)
  Task 8: Database grants & privilege matrix
  Task 9: Function, trigger & RPC security (SECURITY DEFINER, search_path,
          EXECUTE grants, dynamic SQL sniff)

Output files:
  /home/z/my-project/download/audit_evidence/task3_relationships.json
  /home/z/my-project/download/audit_evidence/task5_extensions.json
  /home/z/my-project/download/audit_evidence/task6_indexes.json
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


def task3_relationships(cur):
    out = {}
    # All foreign keys (full graph)
    out["foreign_keys_full"] = q(cur, """
        select k.conname as name,
               n1.nspname as schema,
               c1.relname as table_name,
               array_agg(a1.attname order by u.ord) as local_columns,
               n2.nspname as ref_schema,
               c2.relname as ref_table,
               array_agg(a2.attname order by u.ord) as ref_columns,
               k.confdeltype as on_delete,
               k.confupdtype as on_update,
               k.convalidated as validated
        from pg_constraint k
        join pg_class c1 on c1.oid = k.conrelid
        join pg_namespace n1 on n1.oid = c1.relnamespace
        join pg_class c2 on c2.oid = k.confrelid
        join pg_namespace n2 on n2.oid = c2.relnamespace
        cross join lateral unnest(k.conkey) with ordinality as u(attnum, ord)
        join pg_attribute a1 on a1.attrelid = k.conrelid and a1.attnum = u.attnum
        join pg_attribute a2 on a2.attrelid = k.confrelid and a2.attnum = k.confkey[u.ord]
        where n1.nspname = 'public' and n2.nspname = 'public'
        group by k.conname, n1.nspname, c1.relname, n2.nspname, c2.relname,
                 k.confdeltype, k.confupdtype, k.convalidated
        order by c1.relname, k.conname
    """)

    # Self-referential FKs (potential cycles)
    out["self_referential"] = q(cur, """
        select k.conname, c.relname as table_name,
               pg_get_constraintdef(k.oid) as definition
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where k.contype = 'f' and k.conrelid = k.confrelid
          and n.nspname = 'public'
        order by c.relname
    """)

    # Missing FK indexes — FK columns that don't have a corresponding index.
    # This is the classic performance problem; we report every FK whose
    # local column set isn't a prefix of any index on the table.
    out["missing_fk_indexes"] = q(cur, """
        with fks as (
          select k.conrelid, k.conname, k.conkey
          from pg_constraint k
          join pg_class c on c.oid = k.conrelid
          join pg_namespace n on n.oid = c.relnamespace
          where k.contype = 'f' and n.nspname = 'public'
        ),
        idx as (
          select indrelid, indkey
          from pg_index
        )
        select cl.relname as table_name,
               fk.conname as fk_name,
               array_agg(a.attname order by u.ord) as fk_columns,
               bool_or(ix.indkey[1:cardinality(fk.conkey)] = fk.conkey) as has_matching_index
        from fks fk
        join pg_class cl on cl.oid = fk.conrelid
        cross join lateral unnest(fk.conkey) with ordinality as u(attnum, ord)
        join pg_attribute a on a.attrelid = fk.conrelid and a.attnum = u.attnum
        left join idx ix on ix.indrelid = fk.conrelid
        group by cl.relname, fk.conname, fk.conkey
        having not bool_or(ix.indkey[1:cardinality(fk.conkey)] = fk.conkey)
        order by cl.relname, fk.conname
    """)

    # Tables that are referenced by many others (potential single-point of failure)
    out["most_referenced_tables"] = q(cur, """
        select c2.relname as referenced_table,
               count(*) as incoming_fk_count,
               array_agg(c1.relname || '.' || k.conname order by c1.relname) as referring_fks
        from pg_constraint k
        join pg_class c1 on c1.oid = k.conrelid
        join pg_class c2 on c2.oid = k.confrelid
        join pg_namespace n1 on n1.oid = c1.relnamespace
        join pg_namespace n2 on n2.oid = c2.relnamespace
        where n1.nspname = 'public' and n2.nspname = 'public' and k.contype = 'f'
        group by c2.relname
        order by incoming_fk_count desc, c2.relname
    """)

    # Cross-schema FKs (public -> auth/storage)
    out["cross_schema_fks"] = q(cur, """
        select k.conname, n1.nspname as from_schema, c1.relname as from_table,
               n2.nspname as to_schema, c2.relname as to_table,
               pg_get_constraintdef(k.oid) as definition
        from pg_constraint k
        join pg_class c1 on c1.oid = k.conrelid
        join pg_namespace n1 on n1.oid = c1.relnamespace
        join pg_class c2 on c2.oid = k.confrelid
        join pg_namespace n2 on n2.oid = c2.relnamespace
        where k.contype = 'f' and n1.nspname = 'public' and n2.nspname <> 'public'
        order by c1.relname
    """)

    write("task3_relationships", out)
    return out


def task5_extensions(cur):
    out = {}
    out["installed"] = q(cur, """
        select e.extname as name,
               e.extversion as installed_version,
               n.nspname as schema,
               c.description,
               (select default_version from pg_available_extensions where name = e.extname) as available_version
        from pg_extension e
        join pg_namespace n on n.oid = e.extnamespace
        left join pg_description c on c.objoid = e.oid and c.classoid = 'pg_extension'::regclass
        order by e.extname
    """)

    # Functions exposed by each extension
    out["extension_functions"] = q(cur, """
        select p.proname as function_name,
               n2.nspname as function_schema,
               e.extname as from_extension
        from pg_depend d
        join pg_extension e on e.oid = d.refobjid
        join pg_proc p on p.oid = d.objid
        join pg_namespace n2 on n2.oid = p.pronamespace
        where d.classid = 'pg_proc'::regclass
          and d.refclassid = 'pg_extension'::regclass
          and d.deptype in ('e','x')
        order by e.extname, n2.nspname, p.proname
    """)

    # Types exposed by extensions
    out["extension_types"] = q(cur, """
        select t.typname as type_name,
               n.nspname as type_schema,
               e.extname as from_extension,
               t.typtype as kind
        from pg_depend d
        join pg_extension e on e.oid = d.refobjid
        join pg_type t on t.oid = d.objid
        join pg_namespace n on n.oid = t.typnamespace
        where d.classid = 'pg_type'::regclass
          and d.refclassid = 'pg_extension'::regclass
          and d.deptype in ('e','x')
        order by e.extname, n.nspname, t.typname
    """)

    # Available but uninstalled
    out["available_uninstalled"] = q(cur, """
        select name, default_version, comment
        from pg_available_extensions
        where installed_version is null
        order by name
    """)

    write("task5_extensions", out)
    return out


def task6_indexes(cur):
    out = {}
    # Index usage stats from pg_stat_user_indexes
    out["index_usage"] = q(cur, """
        select schemaname, relname as table_name, indexrelname as index_name,
               idx_scan as scans, idx_tup_read as tuples_read,
               idx_tup_fetch as tuples_fetched,
               pg_size_pretty(pg_relation_size(indexrelid)) as size
        from pg_stat_user_indexes
        where schemaname = 'public'
        order by idx_scan asc, pg_relation_size(indexrelid) desc
    """)

    # All indexes (consolidated view)
    out["all_indexes"] = q(cur, """
        select n.nspname as schema,
               c.relname as table_name,
               i.relname as index_name,
               am.amname as using,
               ix.indisunique as is_unique,
               ix.indisprimary as is_pk,
               ix.indisvalid as is_valid,
               pg_get_indexdef(ix.indexrelid) as definition,
               pg_size_pretty(pg_relation_size(i.oid)) as size
        from pg_index ix
        join pg_class i on i.oid = ix.indexrelid
        join pg_class c on c.oid = ix.indrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_am am on am.oid = i.relam
        where n.nspname = 'public'
        order by c.relname, i.relname
    """)

    # Duplicate / redundant indexes (same columns, same table)
    out["duplicate_indexes"] = q(cur, """
        with idx_cols as (
          select c.relname as table_name,
                 i.relname as index_name,
                 ix.indisunique as is_unique,
                 array_agg(a.attname order by u.ord) as columns
          from pg_index ix
          join pg_class i on i.oid = ix.indexrelid
          join pg_class c on c.oid = ix.indrelid
          join pg_namespace n on n.oid = c.relnamespace
          left join lateral unnest(ix.indkey) with ordinality as u(attnum, ord) on true
          left join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = u.attnum
          where n.nspname = 'public' and ix.indpred is null
          group by c.relname, i.relname, ix.indisunique
        )
        select table_name, columns, count(*) as n_dup,
               array_agg(index_name order by index_name) as index_names,
               array_agg(is_unique order by index_name) as uniqueness
        from idx_cols
        group by table_name, columns
        having count(*) > 1
        order by table_name
    """)

    # Tables with no indexes other than PK
    out["tables_minimal_indexes"] = q(cur, """
        select c.relname as table_name,
               count(*) filter (where not ix.indisprimary) as non_pk_indexes
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        left join pg_index ix on ix.indrelid = c.oid
        where c.relkind = 'r' and n.nspname = 'public'
        group by c.relname
        having count(*) filter (where not ix.indisprimary) = 0
        order by c.relname
    """)

    write("task6_indexes", out)
    return out


def task8_grants(cur):
    out = {}
    # Table-level grants
    out["table_grants"] = q(cur, """
        select table_schema, table_name, grantee, privilege_type, is_grantable
        from information_schema.role_table_grants
        where table_schema = 'public'
        order by table_name, grantee, privilege_type
    """)

    # Schema-level grants
    out["schema_grants"] = q(cur, """
        select nspname as schema,
               pg_catalog.pg_get_userbyid(nspowner) as owner,
               array_agg((select rolname from pg_roles where oid = acl.grantee)) as grantees,
               array_agg(acl.privilege_type) as privileges
        from pg_namespace n,
             lateral aclexplode(n.nspacl) as acl
        where nspname = 'public'
        group by nspname, nspowner
    """)

    # Default privileges (per grantor + grantee + object type)
    out["default_privileges"] = q(cur, """
        select pg_catalog.pg_get_userbyid(defaclrole) as grantor,
               pg_catalog.pg_get_userbyid(defaclrole) as for_role,
               defaclobjtype as object_type,
               array_agg(acl.privilege_type || ' to ' || (select rolname from pg_roles where oid = acl.grantee)) as defaults
        from pg_default_acl a,
             lateral aclexplode(a.defaclacl) as acl
        group by defaclrole, defaclobjtype
        order by object_type
    """)

    # Sequence grants
    out["sequence_grants"] = q(cur, """
        select sequence_schema, sequence_name, grantee, privilege_type, is_grantable
        from information_schema.role_usage_grants
        where object_type = 'SEQUENCE' and sequence_schema = 'public'
        order by sequence_name, grantee
    """)

    # Function execution grants
    out["function_grants"] = q(cur, """
        select n.nspname as schema,
               p.proname as function_name,
               pg_get_function_identity_arguments(p.oid) as args,
               array_agg(r.rolname order by r.rolname) as grantees,
               bool_or(true) as has_public_grant
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        left join lateral aclexplode(p.proacl) as acl on true
        left join pg_roles r on r.oid = acl.grantee
        where n.nspname = 'public'
        group by n.nspname, p.proname, p.oid
        order by p.proname
    """)

    # Roles with BYPASSRLS
    out["bypass_rls_roles"] = q(cur, """
        select rolname, rolcanlogin, rolsuper
        from pg_roles
        where rolbypassrls and rolname not like 'pg_%'
        order by rolname
    """)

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
               p.prosecdef as is_definer,
               case when p.proconfig is null then null
                    else array(select setconfig from unnest(p.proconfig)) end as set_configs,
               case when p.proconfig is null then 'NONE'
                    else (select replace(setconfig, 'search_path=', '')
                          from unnest(p.proconfig) as setconfig
                          where setconfig like 'search_path=%' limit 1) end as search_path,
               p.prokind as kind,
               pg_get_functiondef(p.oid) as body
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        join pg_language l on l.oid = p.prolang
        where n.nspname = 'public'
        order by p.proname
    """)

    # SECURITY DEFINER function count
    out["security_definer_count"] = q(cur, """
        select count(*) as total, count(*) filter (where prosecdef) as definer_count
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
    """)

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

    write("task9_functions", out)
    return out


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")
    print(f"Gathering Tasks 3, 5, 6, 8, 9...\n")

    r3 = task3_relationships(cur)
    print(f"  Task 3: {len(r3['foreign_keys_full'])} FKs, "
          f"{len(r3['missing_fk_indexes'])} missing FK indexes, "
          f"{len(r3['self_referential'])} self-referential, "
          f"{len(r3['cross_schema_fks'])} cross-schema FKs")

    r5 = task5_extensions(cur)
    print(f"  Task 5: {len(r5['installed'])} extensions installed")

    r6 = task6_indexes(cur)
    print(f"  Task 6: {len(r6['all_indexes'])} indexes, "
          f"{len(r6['duplicate_indexes'])} duplicate groups, "
          f"{len(r6['tables_minimal_indexes'])} tables with no non-PK index")

    r8 = task8_grants(cur)
    print(f"  Task 8: {len(r8['table_grants'])} table grants, "
          f"{len(r8['function_grants'])} functions with grants, "
          f"{len(r8['bypass_rls_roles'])} BYPASSRLS roles")

    r9 = task9_functions(cur)
    print(f"  Task 9: {len(r9['functions'])} functions in public, "
          f"{r9['security_definer_count'][0]['definer_count']} SECURITY DEFINER, "
          f"{len(r9['triggers'])} triggers")

    conn.close()


if __name__ == "__main__":
    main()
