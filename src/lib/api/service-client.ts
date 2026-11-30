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

let _untyped: ReturnType<typeof createClient<any>> | null = null;

/**
 * Service-role client WITHOUT the generated `Database` type parameter.
 * ===========================================================================
 * Use ONLY for tables/columns that exist in the live schema but are absent
 * from the generated `database.types.ts` (e.g. `refunds`,
 * `referral_attribution_snapshots`, `payment_attempts`, `audit_logs`,
 * `support_tickets` — added by migrations after the last type regen).
 * Regenerating `database.types.ts` and migrating all callers to the typed
 * `serviceClient()` is a separate, tracked task (API-1 deferred); this helper
 * lets new code avoid spreading `as any` at call sites in the meantime. Same
 * service-role key and usage rules as `serviceClient()`.
 *
 * Typed as `createClient<any>` so `.from(table)` returns rows as `any` (not
 * `never`): callers can read columns the live schema has without a type error,
 * while still getting full autocomplete-free safety review at the call site.
 */
export function serviceClientUntyped() {
  if (_untyped) return _untyped;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error(
      "Service-role client requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY",
    );
  }
  _untyped = createClient<any>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _untyped;
}
