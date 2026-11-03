import { Client } from "pg";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const client = new Client({ connectionString: CONN });
  await client.connect();
  const { rows } = await client.query(
    "select prosrc from pg_proc where proname = 'protect_property_sensitive_columns'"
  );
  const body = rows[0]?.prosrc as string;
  console.log("verification_officer check present:", body.includes("verification_officer"));
  console.log("super_admin bypass present:", body.includes("super_admin"));
  console.log("price_from_kobo protection retained:", body.includes("price_from_kobo"));
  console.log("landlord_id protection retained:", body.includes("landlord_id"));
  // Now insert audit log with NULL actor_id (FK allows null)
  await client.query(`
    insert into public.audit_logs (
      actor_id, actor_email, actor_role, category, action,
      resource_type, resource_id, summary, severity
    ) values (
      null,
      'system@netlodge',
      'super_admin'::public.user_role,
      'security'::public.audit_category,
      'migration.applied',
      'migration',
      '0054_officer_can_change_property_verification_status.sql',
      'QA-Phase-6 fix: allow verification_officer to change properties.verification_status via RPC. RLS still blocks direct PATCH.',
      'warning'::public.audit_severity
    );
  `);
  console.log("✅ Audit log inserted");
  await client.end();
}
main().catch(e => { console.error(e.message); process.exit(1); });
