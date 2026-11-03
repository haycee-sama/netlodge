import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.SUPABASE_SECRET_KEY!;
const sb = createClient(url, key, { auth: { persistSession: false }});
async function main() {
  for (const [id, name] of [["87629afd-37ab-4f50-a099-d0fa8bb47fe7", "Manager"], ["f07e3f29-9c53-475e-8f92-a670c64a1165", "Agent"]]) {
    const { error } = await sb.from("profiles").update({ profile_completed: true }).eq("id", id);
    console.log(`${name}: ${error ? error.message : "✅ profile_completed = true"}`);
  }
}
main();
