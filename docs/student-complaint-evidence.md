# Student complaint evidence

Student complaint evidence is stored as private Cloudinary assets. PostgreSQL stores only metadata in `public.tenant_complaint_attachments`.

## Upload and access flow

1. The Student submits a complaint against a booking they own.
2. The Student may attach up to five files, each no larger than 10 MB. Accepted formats are JPEG, PNG, WebP, PDF and plain text.
3. `POST /api/v1/student/complaints/{id}/attachments` checks the active Student permission, verifies complaint ownership through the user-scoped Supabase client, enforces the upload rate limit and file allowlist, uploads to the private `ticket-attachments` Cloudinary bucket, and registers metadata using the service-role client.
4. If metadata registration fails, the just-uploaded Cloudinary asset is deleted to avoid an orphan.
5. Student list/download routes verify complaint ownership before reading metadata or issuing a five-minute authenticated Cloudinary URL.
6. Landlord and Agent complaint queue APIs first obtain the complaint rows visible under the caller's RLS/property/delegation scope. Only those visible complaint IDs are used to load evidence metadata. Their download routes repeat the complaint visibility check before issuing a five-minute URL.

## Security boundaries

- No public evidence URLs are stored or returned.
- Authenticated browser clients have no direct table grants; the metadata table is FORCE RLS and service-role-only.
- The service-role client is used only after the requester's complaint visibility is independently verified with the user-scoped client.
- Attachment IDs are always scoped to the complaint ID in download queries.
- Signed download responses use `Cache-Control: no-store`.
- Evidence uploads are subject to the existing private `ticket-attachments` Cloudinary configuration and its MIME/size allowlist.

## Deployment

Apply the migration `20261210140000_tenant_complaint_attachments.sql` through the approved TEST-to-production migration workflow. Cloudinary credentials must already be configured for private ticket attachments. Do not run the migration against production as part of this PR without the normal release approval.
