# Legacy migration filename archive

The three files in this directory were historically applied to the TEST project
under non-numeric migration versions:

- `0013a_identity_catalogue_rls`
- `0013b_location_property_rls`
- `0013c_assignment_verification_audit_rls`

Supabase CLI's local migration runner rejects those names because a migration
version must be numeric. Their original SQL blobs are preserved here unchanged.
The executable local/fresh-install replacements are:

- `supabase/migrations/001301_identity_catalogue_rls.sql`
- `supabase/migrations/001302_location_property_rls.sql`
- `supabase/migrations/001303_assignment_verification_audit_rls.sql`

The TEST database already contains the effects of the three legacy scripts.
No remote migration-ledger repair has been performed. Do not run `supabase db
push` against TEST or production until a separately reviewed migration-repair
plan reconciles the old ledger aliases with the numeric replacements. Replaying
the replacement SQL on the existing TEST database without that reconciliation
would attempt to create policies that already exist.
