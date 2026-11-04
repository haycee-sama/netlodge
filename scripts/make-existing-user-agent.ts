import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
try { config(); } catch {}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
  { auth: { persistSession: false } },
);

async function main() {
  // Pick one of the existing student users and convert to agent
  // Use b55f5b68-1ee8-48e5-a522-28d4c485a215
  const userId = "b55f5b68-1ee8-48e5-a522-28d4c485a215";
  
  // 1. Update email + password + name
  console.log("Updating user...");
  const { data: updated, error: ue } = await supabase.auth.admin.updateUserById(userId, {
    email: "agent.test@netlodge.test",
    password: "TestPass123!",
    email_confirm: true,
    user_metadata: { first_name: "Agent", last_name: "Test" },
  });
  if (ue) {
    console.error("Update failed:", ue.message);
    // Try without email change
    console.log("Trying without email change...");
    const { data: u2, error: e2 } = await supabase.auth.admin.updateUserById(userId, {
      password: "TestPass123!",
      email_confirm: true,
      user_metadata: { first_name: "Agent", last_name: "Test" },
    });
    if (e2) { console.error("Update2 failed:", e2.message); return; }
    console.log("Password updated. Email is:", u2.user?.email);
  } else {
    console.log("User updated. Email:", updated.user?.email);
  }
  
  // 2. Get current email
  const { data: profile } = await supabase.from("profiles").select("email, first_name, last_name").eq("id", userId).single();
  console.log("Profile:", profile);
  
  // 3. Update profile name
  const { error: pe } = await supabase.from("profiles").update({
    first_name: "Agent",
    last_name: "Test",
    email: "agent.test@netlodge.test",
  }).eq("id", userId);
  if (pe) console.error("Profile update error:", pe.message);
  
  // 4. Remove student role, add agent
  await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", "student");
  const { error: re } = await supabase.from("user_roles").upsert({
    user_id: userId, role: "agent", reason: "Test setup"
  }, { onConflict: "user_id,role" });
  if (re) console.error("Role error:", re.message);
  else console.log("Agent role assigned");
  
  // 5. Create agent_profiles
  const { error: ape } = await supabase.from("agent_profiles").upsert({
    user_id: userId,
    agency_name: "NetLodge Test Agency",
    display_name: "Agent Test",
    referral_code: "AGENT-TEST-H7VYYF",
    active: true,
  }, { onConflict: "user_id" });
  if (ape) console.error("agent_profiles error:", ape.message);
  else console.log("Agent profile ready");
  
  // 6. Verify
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  console.log("\nFinal roles:", roles?.map(r => r.role));
  const { data: ap } = await supabase.from("agent_profiles").select("*").eq("user_id", userId).maybeSingle();
  console.log("Agent profile:", ap);
}
main();
