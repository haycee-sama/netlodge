import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "./database.types";

/**
 * Typed server-side Supabase client for new API routes.
 *
 * Typed against the TEST schema (src/lib/supabase/database.types.ts, generated
 * via `supabase gen types`). Uses the same cookie-based session as the untyped
 * `createClient()` — the difference is only the TypeScript generic.
 *
 * Never expose the secret key through this client.
 */
export async function createTypedClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component — safe to ignore if middleware refreshes.
          }
        },
      },
    },
  );
}
