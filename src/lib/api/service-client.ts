/**
 * NetLodge API — Service-role Supabase client (server-only).
 * ===========================================================================
 * For trusted server-side operations that bypass RLS (privileged mutations,
 * audit logging with explicit actor). NEVER import this in client code.
 * The service-role key must never appear in browser bundles.
 *
 * Usage rules:
 *   1. Authenticate the user first (via the user-scoped server client).
 *   2. Verify account status, permission, and resource scope.
 *   3. Only THEN use this service-role client for the privileged operation.
 *   4. Write a trustworthy audit event via log_audit_event.
 *
 * Do NOT use service_role as a shortcut around authorization.
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

let _client: ReturnType<typeof createClient<Database>> | null = null;

export function serviceClient() {
  if (_client) return _client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error(
      "Service-role client requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY",
    );
  }
  _client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _client;
}
