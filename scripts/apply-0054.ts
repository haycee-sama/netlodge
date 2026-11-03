import { Client } from "pg";

const PROD_CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";

const SQL = `
create or replace function public.protect_property_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as \$\$
begin
  if public.has_role(auth.uid(), 'super_admin'::public.user_role) then
    return new;
  end if;
  if public.has_role(auth.uid(), 'verification_officer'::public.user_role) then
    if new.price_from_kobo is distinct from old.price_from_kobo then
      raise exception 'Only administrators can change price_from_kobo';
    end if;
    if new.landlord_id is distinct from old.landlord_id then
      raise exception 'Only administrators can change landlord_id (property ownership transfer requires admin action)';
    end if;
    return new;
  end if;
  if new.verification_status is distinct from old.verification_status then
    raise exception 'Only administrators can change verification_status';
  end if;
  if new.price_from_kobo is distinct from old.price_from_kobo then
    raise exception 'Only administrators can change price_from_kobo';
  end if;
  if new.landlord_id is distinct from old.landlord_id then
    raise exception 'Only administrators can change landlord_id (property ownership transfer requires admin action)';
  end if;
  return new;
end;
\$\$;

insert into public.audit_logs (
  actor_id, actor_email, actor_role, category, action,
  resource_type, resource_id, summary, severity
) values (
  '00000000-0000-0000-0000-000000000000'::uuid,
  'system@netlodge',
  'super_admin'::public.user_role,
  'security'::public.audit_category,
  'migration.applied',
  'migration',
  '0054_officer_can_change_property_verification_status.sql',
  'QA-Phase-6 fix: allow verification_officer to change properties.verification_status via RPC. RLS still blocks direct PATCH.',
  'warning'::public.audit_severity
);
`;

async function main() {
  const client = new Client({ connectionString: PROD_CONN });
  await client.connect();
  console.log("Connected to production DB");
  try {
    await client.query(SQL);
    console.log("✅ Migration 0054 applied successfully");
    // Verify the function body was updated
    const { rows } = await client.query(
      "select prosrc from pg_proc where proname = 'protect_property_sensitive_columns'"
    );
    if (rows.length > 0) {
      const body = rows[0].prosrc as string;
      const hasOfficerCheck = body.includes("verification_officer");
      console.log(`verification_officer check present: ${hasOfficerCheck}`);
    }
  } catch (e: any) {
    console.error("❌ Migration failed:", e.message);
    process.exit(1);
  } finally {
    await client.end();
  }
}
main();
