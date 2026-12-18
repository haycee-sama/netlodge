/**
 * Mock Supabase client factory for Vitest unit tests.
 * ===========================================================================
 * Provides a controllable mock of the SSR Supabase client used by
 * src/lib/supabase/server.ts. Tests configure the RPC return values and
 * query results they want; the auth helpers (requireAuth, requirePermission,
 * etc.) then exercise their logic against these mocks.
 *
 * This NEVER touches a real database. No credentials, no network.
 */
import { vi } from "vitest";

export interface MockRpcConfig {
  /** Map of RPC name -> return value (data) or [data, error]. */
  rpc?: Record<string, unknown | { data: unknown; error: PostgrestError | null }>;
}

export interface PostgrestError {
  code: string;
  message: string;
  details?: string;
  hint?: string;
}

export interface MockUser {
  id: string;
  email?: string;
}

export interface MockSupabaseClient {
  auth: {
    getUser: ReturnType<typeof vi.fn>;
    signOut: ReturnType<typeof vi.fn>;
    mfa: {
      getAuthenticatorAssuranceLevel: ReturnType<typeof vi.fn>;
    };
  };
  rpc: ReturnType<typeof vi.fn>;
  from: ReturnType<typeof vi.fn>;
  __rpcConfig: Record<string, unknown>;
  __setQueryData: (data: unknown, error?: PostgrestError | null) => void;
}

/**
 * Build a mock Supabase client. Defaults to an authenticated user with a
 * resolved profile id and an MFA-verified (aal2) session. MFA tests can
 * override the assurance result to verify that enrollment alone is not enough.
 */
export function makeMockSupabaseClient(opts: {
  user?: MockUser | null;
  profileId?: string | null;
  rpcConfig?: MockRpcConfig["rpc"];
  queryData?: unknown;
  queryError?: PostgrestError | null;
} = {}): MockSupabaseClient {
  const user = opts.user === undefined ? { id: "auth-user-1", email: "u@test.netlodge" } : opts.user;
  const profileId = opts.profileId === undefined ? "profile-1" : opts.profileId;

  const rpcConfig: Record<string, unknown> = {};
  if (opts.rpcConfig) {
    for (const [name, val] of Object.entries(opts.rpcConfig)) {
      // Normalize: a plain value becomes { data: value, error: null }
      if (val && typeof val === "object" && "data" in val && "error" in val) {
        rpcConfig[name] = val;
      } else {
        rpcConfig[name] = { data: val, error: null };
      }
    }
  }

  // Pre-seed self_profile_id (used by requireAuth) unless overridden.
  if (!("self_profile_id" in rpcConfig)) {
    rpcConfig["self_profile_id"] = profileId === null
      ? { data: null, error: { code: "P0001", message: "no profile" } }
      : { data: profileId, error: null };
  }

  let currentQueryData: unknown = opts.queryData ?? null;
  let currentQueryError: PostgrestError | null = opts.queryError ?? null;

  const rpc = vi.fn(async (name: string, _args?: unknown) => {
    if (name in rpcConfig) {
      return rpcConfig[name];
    }
    return { data: null, error: null };
  });

  // `from(table)` returns a chainable query builder. We capture the final
  // select/eq/maybeSingle/single into a resolved { data, error }.
  const terminal = () => Promise.resolve({ data: currentQueryData, error: currentQueryError });
  const chain = () => {
    const c: Record<string, unknown> = {};
    const methods = [
      "select", "insert", "update", "delete", "upsert",
      "eq", "neq", "in", "gt", "gte", "lt", "lte", "like", "ilike",
      "order", "range", "limit", "single", "maybeSingle", "not",
      "count", "filter", "match",
    ];
    for (const m of methods) {
      c[m] = vi.fn(() => (m === "single" || m === "maybeSingle" ? terminal() : c));
    }
    // count/head variant returns { count, error }
    c.select = vi.fn((_cols?: string, opts?: { count?: string }) => {
      if (opts?.count) {
        return Promise.resolve({ count: currentQueryData ?? 0, error: currentQueryError });
      }
      return c;
    });
    return c;
  };

  const from = vi.fn(() => chain());

  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user }, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      mfa: {
        getAuthenticatorAssuranceLevel: vi.fn(async () => ({
          data: { currentLevel: "aal2", nextLevel: "aal2" },
          error: null,
        })),
      },
    },
    rpc,
    from,
    __rpcConfig: rpcConfig,
    __setQueryData: (data: unknown, error?: PostgrestError | null) => {
      currentQueryData = data;
      currentQueryError = error ?? null;
    },
  };
}

/**
 * NOTE on vi.mock: vi.mock() is hoisted by Vitest to the top of the test file
 * BEFORE any imports. It CANNOT be called from inside a helper module. Each
 * test file that needs a mocked Supabase server client MUST call vi.mock()
 * at its own top level, then import this helper's makeMockSupabaseClient()
 * and assign the mock instance via the setter pattern shown in
 * authorization.test.ts.
 *
 * Example (in a test file):
 *   const mockClientRef: { current: MockSupabaseClient } = { current: null as any };
 *   vi.mock("@/lib/supabase/server", () => ({
 *     createClient: vi.fn(async () => mockClientRef.current),
 *   }));
 *   import { makeMockSupabaseClient } from "../../helpers/mock-supabase";
 *   beforeEach(() => { mockClientRef.current = makeMockSupabaseClient(); });
 */

/** Type helper for the AuthenticatedUser shape returned by require* helpers. */
export interface AuthenticatedUser {
  user: MockUser;
  profileId: string;
}
