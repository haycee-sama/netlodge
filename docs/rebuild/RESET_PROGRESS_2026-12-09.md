# NetLodge TEST Rebuild Progress — 2026-12-09

## Reset execution
The user explicitly approved an in-place destructive reset of `netlodge-test` (`mmepornkpjfuvsmbzrlg`) on the existing Free-plan project. No paid development branch or replacement project was created.

Completed:
- Dropped and recreated the `public` schema.
- Deleted all 992 pre-reset rows from `auth.users`.
- Moved the legacy `citext` and `btree_gist` extensions into the existing `extensions` schema so they survive the public-schema reset.
- Archived the previous 126-row migration ledger at `netlodge_legacy.schema_migrations_20261209`.
- Created a clean `supabase_migrations.schema_migrations` ledger with the `0000_reset_baseline` marker.
- Replayed the repository migration chain `0001` through `0113` (including the 0013a/b/c files) from `rebuild/fresh-supabase-foundation`.

## Current schema verification
After replay:
- Public base tables: 79
- Public views: 4
- Public routines: 113
- Public tables with RLS enabled: 79
- Auth users: 0

The 79-table result matches the expected application schema footprint from the source migration chain. It does not imply that the schema is fully validated or production-ready.

## Storage boundary
- 13 Storage object records and 6 buckets remain.
- The connected Supabase toolset does not expose the Storage object deletion API.
- Storage metadata was deliberately not deleted directly in SQL because doing so would not reliably remove underlying object-store bytes and could orphan files.
- Storage is therefore **not reset**.

## Migration provenance gap
The old live ledger contained 126 migrations. The repository source branch contains 116 migration files through `0113`. The ten live-only migrations (0114–0123) remain preserved in the archived database ledger but are not present as complete source files in the repository:
- 0114 drop stale log_audit_event overload
- 0115 restore hold.created audit in create_booking
- 0116 agent assignment transition RPCs
- 0117 assign marketplace role on verification
- 0118 fix phone confirmation field reference
- 0119 activate account on email confirmation
- 0120–0123 permission assignments for student, landlord, agent, and admin

Some archived statement text is capped at 5,000 characters, so 0114–0116 cannot be treated as complete source recovery. These changes must be reconstructed, reviewed, and checked into GitHub as new canonical migrations before declaring the rebuild complete.

## Initial advisor results
The post-replay Supabase checks still report:
- 4 SECURITY DEFINER views
- 1 SECURITY DEFINER function executable by anon (`get_property_review_aggregate`)
- 6 functions with mutable search_path
- 8 RLS auth-initplan findings
- 12 multiple-permissive-policy findings
- 1 duplicate index pair

These are remediation items for review; no blanket function revocations or policy changes should be made without checking intended app behavior.

## Next steps
1. Reconstruct and commit the 0114–0123 fixes as complete, reviewed source migrations.
2. Validate the booking, audit, role-provisioning, and permission-assignment RPC contracts.
3. Review and remediate the current Supabase security/performance findings.
4. Inspect the real `/api/chat` implementation and replace any active `z-ai-web-dev-sdk` use before removing the dependency.
5. Run the Next.js typecheck/build and targeted integration tests against the rebuilt TEST schema.
