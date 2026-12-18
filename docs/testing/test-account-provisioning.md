# NetLodge TEST account provisioning

This utility provisions synthetic sign-in accounts in the isolated Supabase TEST project only. It never provisions accounts in Production.

## Safety boundaries

- Hard-coded project reference allowlist: `mmepornkpjfuvsmbzrlg`.
- Requires the explicit `NETLODGE_TEST_PROVISION_CONFIRM` value to match that project reference.
- Requires the canonical TEST project URL; a Production or other project URL is rejected.
- Uses Supabase Auth Admin APIs. It never inserts into `auth.users` directly.
- Uses a server-side secret key only. Never use a publishable/anon key.
- Existing Landlord and Agent identities are checked against their current active application role before their passwords are rotated. These are the known synthetic identities already linked to seeded properties and Agent assignments.
- Existing newly introduced QA identities are only rotated when their protected `app_metadata.netlodge_test_fixture` flag is present.
- All new users are pre-confirmed synthetic accounts; no email is sent.
- Credentials are generated independently with cryptographically secure randomness.
- Credentials are encrypted with AES-256-GCM and written to a local `.local/` JSON envelope with owner-only permissions. The script does not print passwords.
- `root_admin` and `service_worker` are intentionally excluded. A TEST `super_admin` fixture is included to test the highest ordinary administrative board without creating a root break-glass identity.
- Do not commit, upload, email, or reuse the generated credentials. Do not run this script against Production.

## Accounts created or prepared

| Email | Application role | Notes |
|---|---|---|
| `phase2-owner-20261209@netlodge.invalid` | Landlord | Existing synthetic property owner; password rotated |
| `phase2-coowner-20261209@netlodge.invalid` | Landlord | Existing synthetic co-owner; password rotated |
| `qa-landlord-new@netlodge.invalid` | Landlord | Fresh landlord onboarding and property-verification journey |
| `phase2-agent-20261209@netlodge.invalid` | Agent | Existing synthetic Agent; assignments preserved; password rotated |
| `qa-student-unilag@netlodge.invalid` | Student | UNILAG test profile |
| `qa-student-esut@netlodge.invalid` | Student | ESUT test profile; separate identity for isolation tests |
| `qa-support-admin@netlodge.invalid` | Support Admin | Support board |
| `qa-finance-admin@netlodge.invalid` | Finance Admin | Finance board; no real-money actions |
| `qa-operations-admin@netlodge.invalid` | Operations Admin | Operations board |
| `qa-verification-officer@netlodge.invalid` | Verification Officer | Verification queue |
| `qa-risk-admin@netlodge.invalid` | Risk Admin | Risk board |
| `qa-support-supervisor@netlodge.invalid` | Support Supervisor | Supervisor workflows |
| `qa-super-admin@netlodge.invalid` | Super Admin | TEST-only elevated admin coverage |

All accounts use the synthetic `@netlodge.invalid` domain. They are for direct password sign-in in the TEST deployment; password-reset email delivery is not expected.

## GitHub Actions setup (recommended)

The repository workflow is `.github/workflows/provision-test-accounts.yml`. It is manually triggered, restricted to `feature/agent-delegated-operations`, requires the exact confirmation phrase, and targets the GitHub Environment named `netlodge-test`.

Before running it, configure these **Environment secrets** under GitHub → Settings → Environments → `netlodge-test`:

- `SUPABASE_SECRET_KEY`: the TEST project's secret/service-role key.
- `NETLODGE_TEST_CREDENTIALS_ENCRYPTION_KEY`: a separate random secret of at least 32 characters. Generate it locally (for example, `openssl rand -base64 48`) and retain it securely. Never reuse the Supabase key for encryption.

The workflow uploads only the AES-256-GCM encrypted credential envelope as a one-day artifact. Anyone with repository artifact access may download that encrypted file, but cannot decrypt it without the separate encryption secret. Keep repository access restricted.

**Important:** GitHub only offers `workflow_dispatch` for a workflow after its workflow file exists on the repository's default branch. This branch's draft PR must be merged before the manual workflow will appear in the Actions UI. Do not merge the PR solely to provision accounts without reviewing the entire PR and explicitly deciding to merge it.

## One-time local setup

1. Obtain the TEST project's secret/service-role key from Supabase Dashboard → Project Settings → API Keys. Do not paste it into ChatGPT, source code, or a GitHub file.
2. In the repository root, create `.env.test.local` (already ignored by Git) with:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://mmepornkpjfuvsmbzrlg.supabase.co
SUPABASE_SECRET_KEY=your_TEST_secret_key
NETLODGE_TEST_PROVISION_CONFIRM=mmepornkpjfuvsmbzrlg
```

If the project still uses the legacy service-role JWT, the variable name `SUPABASE_SERVICE_ROLE_KEY` is also accepted. Do not set both unless you know which key is current.

3. Install dependencies using the repository's lockfile, then run:

```bash
bun run test:provision-accounts
```

4. For a local run, open the encrypted file under `.local/netlodge-test-accounts-*.json.enc`. To decrypt it, add the same `NETLODGE_TEST_CREDENTIALS_ENCRYPTION_KEY` to `.env.test.local` and run:

```bash
bun run test:decrypt-accounts -- .local/netlodge-test-accounts-<timestamp>.json.enc
```

The plaintext file is created as `.local/netlodge-test-accounts-decrypted.json` with owner-only permissions. Keep it private. Running provisioning again rotates passwords for managed fixtures and writes a new encrypted credential file; old credentials will no longer work.

For a GitHub Actions run, download the one-day encrypted artifact from the completed run, place it under `.local/`, and use the same decrypt command.

## What the script does not do

- It does not create or alter Production users.
- It does not create a root administrator or internal worker identity.
- It does not mark Students, Landlords, Agents, properties, or documents as verified.
- It does not create bookings, payments, refunds, payouts, or ledger entries.
- It does not move money or invoke Paystack.
- It does not send email.
- It does not grant the Agent ownership, payout, refund, finance, or verification-approval permissions.

After provisioning, run authenticated role-by-role HTTP tests and verify the two Student identities cannot read or mutate one another's records. This utility only creates login identities and role-specific profile rows; it does not claim that every board's workflow fixtures are complete.
