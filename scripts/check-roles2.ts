import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.SUPABASE_SECRET_KEY || "";
const sb = createClient(url, key, { auth: { persistSession: false }});

async function main() {
  // Check user_roles
  const { data: roles, error: rolesError } = await sb.from("user_roles")
    .select("user_id, role")
    .in("user_id", ["87629afd-37ab-4f50-a099-d0fa8bb47fe7", "f07e3f29-9c53-475e-8f92-a670c64a1165"]);
  console.log("=== user_roles ===");
  console.log(roles?.map(r => `${r.user_id}: ${r.role}`).join("\n") ?? "none");
  if (rolesError) console.log("Error:", rolesError.message);
  
  // Check profiles
  const { data: profiles, error: profError } = await sb.from("profiles")
    .select("id, first_name, last_name")
    .in("id", ["87629afd-37ab-4f50-a099-d0fa8bb47fe7", "f07e3f29-9c53-475e-8f92-a670c64a1165"]);
  console.log("\n=== profiles ===");
  console.log(profiles?.map(p => `${p.id}: ${p.first_name} ${p.last_name}`).join("\n") ?? "NONE FOUND");
  if (profError) console.log("Error:", profError.message);
}
main();
