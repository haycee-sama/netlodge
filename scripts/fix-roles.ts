import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.SUPABASE_SECRET_KEY!;
const sb = createClient(url, key, { auth: { persistSession: false }});

const managerId = "87629afd-37ab-4f50-a099-d0fa8bb47fe7";
const agentId = "f07e3f29-9c53-475e-8f92-a670c64a1165";

async function main() {
  // Remove the 'student' role from both users
  const { error: delMgr } = await sb.from("user_roles")
    .delete()
    .eq("user_id", managerId)
    .eq("role", "student");
  if (delMgr) console.error("Manager student role delete:", delMgr.message);
  else console.log("✅ Removed 'student' role from manager");

  const { error: delAgt } = await sb.from("user_roles")
    .delete()
    .eq("user_id", agentId)
    .eq("role", "student");
  if (delAgt) console.error("Agent student role delete:", delAgt.message);
  else console.log("✅ Removed 'student' role from agent");

  // Update profiles with proper names
  const { error: mgrProf } = await sb.from("profiles")
    .update({ first_name: "Manager", last_name: "Test" })
    .eq("id", managerId);
  if (mgrProf) console.error("Manager profile:", mgrProf.message);
  else console.log("✅ Manager profile updated");

  const { error: agtProf } = await sb.from("profiles")
    .update({ first_name: "Agent", last_name: "Test" })
    .eq("id", agentId);
  if (agtProf) console.error("Agent profile:", agtProf.message);
  else console.log("✅ Agent profile updated");

  // Verify
  const { data: roles } = await sb.from("user_roles")
    .select("user_id, role")
    .in("user_id", [managerId, agentId]);
  console.log("\n=== Final roles ===");
  roles?.forEach(r => console.log(`  ${r.user_id === managerId ? "manager" : "agent"}: ${r.role}`));
}
main();
