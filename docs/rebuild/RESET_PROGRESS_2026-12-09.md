# NetLodge TEST Rebuild Progress — 2026-12-09

## Reset execution
The user explicitly approved an in-place destructive reset of `netlodge-test` (`mmepornkpjfuvsmbzrlg`) on the existing Free-plan project. No paid development branch or replacement project was created.

Completed:
- Dropped and recreated the `public` schema.
- Deleted all 992 pre-reset rows from `auth.users`; current Auth user count is 0.
- Moved `citext` and `btree_gist` into the existing `extensions` schema so they survive the public-schema reset.
- Archived the old 126-row migration ledger at `netlodge_legacy.schema_migrations_20261209`.
- Created a clean `supabase_migrations.schema_migrations` ledger with `0000_reset_baseline`.
- Replayed the repository migration chain `0001` through `0113` (including 0013a/b/c).
- Reconstructed and committed the live-only audit, booking-hold, agent-assignment, and auth/role fixes as migrations 0114–0117.
- Consolidated the old 0118 phone-field correction and 0119 email-confirmation activation behavior into the final implementation in 0117.
- Restored missing student, landlord, agent, and admin permission mappings in 0120–0123.
- Added 0124 to run the formerly optional reference-data bootstrap during this rebuild.
- Added 0125 to harden views, pin trigger-function search paths, remove a duplicate index, and tune auth RLS policy evaluation.

## Current database verification
- Public base tables: 79
- Public views: 4
- Public routines: 113
- Public tables with RLS enabled: 79
- Auth users: 0
- Profiles: 0

Reference catalogues after 0124:
- Roles: 12
- Permissions: 197
- Role-permission mappings: 262
- Financial accounts: 10
- Retention policies: 8
- Platform configuration definitions: 11
- Notification templates: 21

The geographic directory is currently empty: 0 states and 0 universities. The schema is ready, but the Nigerian states/LGAs/cities/universities/campuses dataset still needs to be supplied and seeded before property onboarding or discovery can work.

## Storage boundary
- 13 Storage object records and 6 buckets remain.
- The connected Supabase toolset does not expose the Storage object deletion API.
- Storage metadata was deliberately not deleted directly in SQL because doing so would not reliably remove underlying object-store bytes and could orphan files.
- Storage is therefore **not reset** and still requires cleanup through the supported Storage API.

## Migration provenance
The archived legacy ledger contains 127 rows: the original 126 live migrations plus the one-time reset record. The new active ledger contains 126 rows from `0000_reset_baseline` through `0125_security_invoker_and_policy_tuning`. The repository's original 116 migration files through 0113 are preserved in Git. The live-only changes were reconstructed as canonical source migrations:
- 0114: drop stale `log_audit_event` overload
- 0115: restore `hold.created` audit event in `create_booking`
- 0116: atomic agent assignment accept/reject RPCs
- 0117: role assignment after email verification, corrected `phone_confirmed_at` reference, and account activation on email confirmation
- 0120–0123: restore missing student/landlord/agent/admin permission assignments
- 0124: seed role/permission and platform reference catalogues
- 0125: security-invoker views and RLS policy tuning

The old archived 0114–0116 SQL text was truncated in the migration ledger, so those source files were reconstructed from the preserved migration chain, schema, and design contracts rather than copied as complete original text.

## Security and performance review
Post-0125 Supabase advisor results no longer report:
- SECURITY DEFINER views
- anon-executable SECURITY DEFINER functions
- mutable search paths on the six flagged trigger functions
- auth RLS initplan warnings
- the duplicate payout index

Remaining advisor warnings:
- 64 SECURITY DEFINER RPCs executable by authenticated users. These are not blanket-revoked because many are intended business RPCs; each requires function-by-function authorization review.
- 12 multiple-permissive-policy performance findings. These require careful consolidation without changing intended access.

## Chat SDK replacement
- Added `src/app/api/chat/route.ts` with request validation, IP-based read-tier rate limiting, bounded history, a server-side OpenAI Responses API adapter, timeout handling, and safe fallback responses.
- Updated the widget to use the adapter and limit history to the latest 10 messages.
- Added a privacy reminder not to share passwords, codes, or payment details.
- Removed `z-ai-web-dev-sdk` from `package.json` and `bun.lock`.
- Added `OPENAI_API_KEY` and optional `OPENAI_MODEL` to `.env.example`; the model defaults to `gpt-6-luna`. Configure the API key in Vercel for live AI responses; without it the route safely falls back to /help and /contact.

## Deployment and remaining readiness
- The Vercel status check succeeded for an earlier migration-only commit. The latest Responses API chat-route commit (`74f95c2`) is still **pending** at Vercel, so its deployment/build is not yet verified.
- No changes have been merged to `main`.
- The live TEST database is rebuilt but not yet application-ready until the geographic directory is seeded, Storage cleanup is handled, the OpenAI environment variables are configured, and targeted integration tests are run.

## Next steps
1. Seed the Nigeria geographic directory and approved university/campus catalogue.
2. Remove the 13 remaining Storage objects through the supported Storage API, then remove/recreate buckets only if required by the final bucket policy.
3. Configure `OPENAI_API_KEY` and `OPENAI_MODEL` in the Vercel project and verify the preview chat endpoint.
4. Review the 64 authenticated SECURITY DEFINER RPC grants function by function and consolidate the 12 permissive-policy overlaps safely.
5. Run targeted signup/verification, role assignment, booking, payment, audit, agent-assignment, and property-discovery tests.
