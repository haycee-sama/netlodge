#!/usr/bin/env python3
"""Phase 1 Audit — Task 7: RLS Audit.

For every public-schema table with RLS, capture:
  - Policy name, command (SELECT/INSERT/UPDATE/DELETE/ALL), permissive/restrictive
  - Roles the policy applies to
  - USING expression (read access check)
  - WITH CHECK expression (write validation)
  - Whether the policy references auth.uid() (user-bound)
  - Whether the policy is unconditional (true / 1=1 / using (true))

Also identify:
  - Tables with RLS enabled but no policies (everything blocked)
  - Tables with policies that use USING (true) — possibly over-permissive
  - Tables where policy grants to 'public'/'anon' — anonymous reach
  - Per-table policy count (multiple policies of same command = UNION,
    restrictive + permissive = intersection)

Output: /home/z/my-project/download/audit_evidence/task7_rls.json
"""
import sys, os, json, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "tables": []}

    # All public tables with their RLS state
    tables = q(cur, """
        select c.relname as name,
               c.relrowsecurity as rls_enabled,
               c.relforcerowsecurity as rls_forced,
               pg_catalog.pg_get_userbyid(c.relowner) as owner
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
        order by c.relname
    """)

    for t in tables:
        info = dict(t)
        # All policies on this table
        info["policies"] = q(cur, """
            select p.polname as name,
                   c.relname as table_name,
                   case p.polcmd
                      when '*' then 'ALL'
                      when 'r' then 'SELECT'
                      when 'a' then 'INSERT'
                      when 'w' then 'UPDATE'
                      when 'd' then 'DELETE'
                      else p.polcmd::text end as command,
                   p.polpermissive as permissive,
                   array(
                     select rolname
                     from pg_roles
                     where oid = any(p.polroles) or p.polroles = '{0}'::oid[]
                     order by rolname
                   ) as applied_to_roles,
                   case when p.polroles = '{0}'::oid[] then true else false end as applies_to_public,
                   pg_get_expr(p.polqual, p.polrelid) as using_expr,
                   pg_get_expr(p.polwithcheck, p.polrelid) as with_check_expr
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = %s
            order by p.polname
        """, (t["name"],))

        # Storage.objects policies that mention this table's bucket (best-effort)
        info["storage_policies"] = q(cur, """
            select p.polname as name,
                   case p.polcmd
                      when '*' then 'ALL'
                      when 'r' then 'SELECT'
                      when 'a' then 'INSERT'
                      when 'w' then 'UPDATE'
                      when 'd' then 'DELETE'
                      else p.polcmd::text end as command,
                   pg_get_expr(p.polqual, p.polrelid) as using_expr,
                   pg_get_expr(p.polwithcheck, p.polrelid) as with_check_expr
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'storage' and c.relname = 'objects'
              and (pg_get_expr(p.polqual, p.polrelid) like %s
                   or pg_get_expr(p.polwithcheck, p.polrelid) like %s)
            order by p.polname
        """, (f"%{t['name']}%", f"%{t['name']}%"))

        # Heuristic flags
        info["flags"] = []
        for pol in info["policies"]:
            ue = pol.get("using_expr") or ""
            wce = pol.get("with_check_expr") or ""
            # Over-permissive patterns
            if re.search(r'\busing\s*\(\s*(true|1\s*=\s*1)\s*\)', ue, re.I):
                info["flags"].append(f"{pol['name']}: USING(true) — over-permissive")
            if re.search(r'\bwith check\s*\(\s*(true|1\s*=\s*1)\s*\)', wce, re.I):
                info["flags"].append(f"{pol['name']}: WITH CHECK(true) — over-permissive")
            # Anon reach
            if pol.get("applies_to_public") or 'anon' in (pol.get("applied_to_roles") or []):
                info["flags"].append(f"{pol['name']}/{pol['command']}: reachable by anon/public")
            # Missing auth.uid reference for user-data tables
            if (t["name"] in ("profiles","bookings","favourites","notifications",
                              "user_roles","user_permissions","user_status_history",
                              "conversations","messages","conversation_read_state",
                              "referrals","referral_codes","bank_accounts","payment_methods",
                              "student_profiles","landlord_profiles","agent_profiles")
                and 'auth.uid' not in ue.lower()
                and 'auth.uid' not in wce.lower()
                and 'true' not in ue.lower()):
                info["flags"].append(f"{pol['name']}: user-data table policy without auth.uid() reference")

        out["tables"].append(info)

    # Aggregate findings
    total_policies = sum(len(t["policies"]) for t in out["tables"])
    tables_no_policies = [t["name"] for t in out["tables"] if not t["policies"] and t["rls_enabled"]]
    tables_using_true = []
    tables_anon_reach = []
    for t in out["tables"]:
        for flag in t["flags"]:
            if "USING(true)" in flag or "WITH CHECK(true)" in flag:
                tables_using_true.append((t["name"], flag))
            if "reachable by anon/public" in flag:
                tables_anon_reach.append((t["name"], flag))

    out["summary"] = {
        "total_tables": len(out["tables"]),
        "tables_with_rls": sum(1 for t in out["tables"] if t["rls_enabled"]),
        "tables_rls_forced": sum(1 for t in out["tables"] if t["rls_forced"]),
        "tables_with_rls_no_policies": tables_no_policies,
        "total_policies": total_policies,
        "tables_with_over_permissive_policies": tables_using_true,
        "tables_anon_reachable": tables_anon_reach,
    }

    with open("/home/z/my-project/download/audit_evidence/task7_rls.json", 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote task7_rls.json")
    print(f"  Tables: {out['summary']['total_tables']}")
    print(f"  RLS enabled: {out['summary']['tables_with_rls']}")
    print(f"  RLS forced: {out['summary']['tables_rls_forced']}")
    print(f"  Tables RLS-enabled but no policies: {len(tables_no_policies)}")
    print(f"  Total policies: {total_policies}")
    print(f"  Tables with over-permissive (USING/WITH true): {len(tables_using_true)}")
    print(f"  Tables reachable by anon/public: {len(tables_anon_reach)}")
    conn.close()


if __name__ == "__main__":
    main()
