# Workstream A — Independent Fresh-Project Installation

## Status: BLOCKED

**Date:** 2026-11-26
**Phase:** 11
**Directive reference:** §3 (Workstream A — Independent fresh-project installation)

## Blocker

A genuinely independent second Supabase project cannot be created in this
environment because the credentials required to call the Supabase Management
API are not available.

### What is available

| Credential | Type | Sufficient for project creation? |
|---|---|---|
| Postgres DSN for TEST (`mmepornkpjfuvsmbzrlg`) | Direct DB connection | No |
| Postgres DSN for fresh-install (`bwllicrjqhzytxiikxgx`) | Direct DB connection | No |
| `SUPABASE_SECRET_KEY` env var | Project-level service-role key | No (project-scoped, not a personal access token) |

### What is missing

- **Supabase Personal Access Token (PAT)** — required by the Supabase Management
  API (`https://api.supabase.com/v1/projects`) to create a new project.
- `SUPABASE_ACCESS_TOKEN` environment variable — not set.
- `~/.supabase/access-token` file — not present.
- `npx supabase login` has not been run interactively (no human to complete
  the browser OAuth flow in this sandbox).

### Verification of the blocker

```
$ npx supabase projects list
Access token not provided. Supply an access token by running `supabase login`
or setting the SUPABASE_ACCESS_TOKEN environment variable.
```

`supabase projects create` is therefore not possible.

## Why no workaround was attempted

Per directive §3.3: "Do not reuse the previously reset fresh-install project
as the independent second project." The fresh-install project
(`bwllicrjqhzytxiikxgx`) was reset and replayed in Phase 10 — it cannot
serve as the independent second project.

A schema-level install (creating a second schema like `netlodge_phase11` on
an existing project) was considered and rejected because the NetLodge
migrations are hardcoded to the `public` schema. Installing to a different
schema would require rewriting migrations, which violates §3.8 ("Do not
manually edit migrations") and §3.9 ("Do not preprocess, strip, or rewrite
SQL").

## Exact steps for an authorized person to complete this test

1. Generate a Supabase Personal Access Token:
   - Sign in to https://supabase.com/dashboard/account/tokens
   - Click "Generate new token"
   - Name it `phase11-cert`
   - Copy the token value (starts with `sbp_`)

2. Set the token in the environment:
   ```bash
   export SUPABASE_ACCESS_TOKEN="sbp_..."
   ```

3. Create a new disposable Supabase project (eu-west-1 or any region):
   ```bash
   npx supabase projects create netlodge-phase11-cert \
     --org-id <your-org-id> \
     --db-password "<strong-password>" \
     --region eu-west-1
   ```
   Or create it via the dashboard at
   https://supabase.com/dashboard/new — note the project ref and database
   password.

4. Wait for the project to finish provisioning (status `ACTIVE`):
   ```bash
   npx supabase projects list
   ```

5. Construct the direct connection string (port 5432, NOT pgbouncer 6543):
   ```
   postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres
   ```

6. From the repository root, run the canonical installation command:
   ```bash
   bash scripts/install/fresh_install.sh "$DATABASE_URL"
   ```

7. Verify (the script does this automatically, but re-verify manually):
   ```bash
   python3 scripts/install/migrate.py "$DATABASE_URL" --status      # 116 applied, 0 pending
   python3 scripts/install/verify_zero_seed.py "$DATABASE_URL"      # 0 application rows
   python3 scripts/install/verify_schema.py "$DATABASE_URL"         # 42/42 PASS
   ```

8. If all checks pass, independent-project certification = PASS.
   If any check fails, capture the failure output and do NOT reset the
   project — report the failure for root-cause analysis.

9. After certification, the disposable project can be paused or deleted via
   the dashboard.

## Supplementary evidence (not a substitute for the independent test)

As supplementary evidence that the committed migration chain still installs
cleanly, the Phase 10 fresh-install project was reset and re-replayed using
the exact canonical command. This re-confirmatory replay is documented in
`scripts/audit/evidence/phase11/supplementary_replay_log.txt`. It is NOT the
independent-project certification required by §3 — it reuses the
already-reset project, which §3.3 forbids as the independent test.

## Conclusion

Independent-project certification is **BLOCKED** pending a Supabase PAT.
All other Phase 11 workstreams proceed. The committed installation command
and migration chain have been verified on the Phase 10 target and via the
17-test runner certification suite (Workstream B), which provides strong
evidence of reproducibility — but the directive's specific requirement for
a genuinely independent second project cannot be met without the missing
credential.
