import { Client } from "pg";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";

const FN_SQL = `
create or replace function public.protect_property_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
$$;
`;

async function main() {
  const client = new Client({ connectionString: CONN });
  await client.connect();
  console.log("Connected. Applying function replacement...");
  await client.query(FN_SQL);
  console.log("✅ Function replaced");
  const { rows } = await client.query(
    "select prosrc from pg_proc where proname = 'protect_property_sensitive_columns'"
  );
  if (rows.length > 0) {
    const body = rows[0].prosrc as string;
    console.log("verification_officer check present:", body.includes("verification_officer"));
    console.log("super_admin bypass present:", body.includes("super_admin"));
  } else {
    console.log("⚠️ Function not found after creation");
  }
  await client.end();
}
main().catch(e => { console.error("❌", e.message); process.exit(1); });
