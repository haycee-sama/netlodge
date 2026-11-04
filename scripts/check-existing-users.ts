import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
try { config(); } catch {}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
  { auth: { persistSession: false } },
);

async function main() {
  // List all users
  const { data, error } = await supabase.auth.admin.listUsers();
  if (error) { console.error("listUsers error:", error.message); return; }
  console.log("Total users:", data.users.length);
  for (const u of data.users) {
    console.log(`  ${u.email} (id: ${u.id})`);
  }
  
  // List profiles
  const { data: profiles, error: pErr } = await supabase.from("profiles").select("id, email").limit(50);
  if (pErr) console.error("profiles error:", pErr.message);
  else {
    console.log("\nProfiles:");
    for (const p of (profiles ?? [])) {
      console.log(`  ${p.email} (id: ${p.id})`);
    }
  }
  
  // List user_roles
  const { data: roles, error: rErr } = await supabase.from("user_roles").select("user_id, role").limit(50);
  if (rErr) console.error("roles error:", rErr.message);
  else {
    console.log("\nUser roles:");
    for (const r of (roles ?? [])) {
      console.log(`  ${r.user_id} → ${r.role}`);
    }
  }
}
main();
