import { createClient } from "@supabase/supabase-js";
const url = "process.env.NEXT_PUBLIC_SUPABASE_URL!";
const key = "process.env.SUPABASE_SECRET_KEY!";
const sb = createClient(url, key, { auth: { persistSession: false }});

async function main() {
  // List all users
  const { data: { users }, error } = await sb.auth.admin.listUsers();
  if (error) { console.error("Error:", error.message); return; }
  
  console.log("=== All auth users ===");
  for (const u of users) {
    console.log(`  ${u.email} | id: ${u.id} | confirmed: ${u.email_confirmed_at ? "yes" : "no"} | created: ${u.created_at}`);
  }
  
  // Check specific accounts
  const emails = ["manager.test@netlodge.test", "agent.test@netlodge.test", "student.test@netlodge.test", "landlord.test@netlodge.test"];
  console.log("\n=== Target account check ===");
  for (const email of emails) {
    const found = users.find(u => u.email === email);
    console.log(`  ${email}: ${found ? "EXISTS" : "NOT FOUND"}`);
  }
}
main();
