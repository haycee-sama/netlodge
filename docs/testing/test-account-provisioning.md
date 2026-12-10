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
- Credentials are written to a local `.local/` JSON file with owner-only permissions. The script does not print passwords.
- `root_admin` and `service_worker` are intentionally excluded. A TEST `super_admin` fixture is included to test the highest ordinary administrative board without creating a root break-glass identity.
- Do not commit, upload, email, or reuse the generated credentials. Do not run this script against Production.

## Accounts created or prepared

| Email | Application role | Notes |
|---|---|---|
| `phase2-owner-20261209@netlodge.invalid` | Landlord | Existing synthetic property owner; password rotated |
| `phase2-coowner-20261209@netlodge.invalid` | Landlord | Existing synthetic co-owner; password rotated |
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

## One-time setup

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

4. Open the generated file under `.local/netlodge-test-accounts-*.json`. It contains a different random password for every account. Keep it private. Running the script again rotates passwords for the managed fixtures and writes a new credential file; old credentials will no longer work.

## What the script does not do

- It does not create or alter Production users.
- It does not create a root administrator or internal worker identity.
- It does not mark Students, Landlords, Agents, properties, or documents as verified.
- It does not create bookings, payments, refunds, payouts, or ledger entries.
- It does not move money or invoke Paystack.
- It does not send email.
- It does not grant the Agent ownership, payout, refund, finance, or verification-approval permissions.

After provisioning, run authenticated role-by-role HTTP tests and verify the two Student identities cannot read or mutate one another's records. This utility only creates login identities and role-specific profile rows; it does not claim that every board's workflow fixtures are complete.
