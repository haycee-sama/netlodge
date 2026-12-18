/**
 * Frontend authentication abstraction.
 *
 * Integrates with Supabase Auth. There is no demo mode, no localStorage
 * fallback, and no client-side role switching. The role stored here is
 * derived from the database via the auth-service and is used purely to
 * decide which UI shell to render.
 *
 * Security rules:
 *  - Any privileged operation MUST be authorised by a trusted backend.
 *  - The frontend never grants privileges.
 *  - If Supabase is unreachable, the user is treated as unauthenticated.
 */

"use client";

import * as React from "react";
import type { UserRole } from "@/lib/types";

export interface AuthSession {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  role: UserRole;
  /** ISO timestamp when the session was created. */
  issuedAt: string;
  /** Always true — sessions are always backed by Supabase Auth. */
  authenticated: true;
}

export interface AuthContextValue {
  session: AuthSession | null;
  isLoading: boolean;
  authError: string | null;
  retrySession: () => void;
  /**
   * Signs the user out by calling supabase.auth.signOut().
   * Returns true if the server-side session was invalidated successfully,
   * false if the call failed (network error, Supabase error, etc.).
   *
   * On success: clears the local session state. The onAuthStateChange
   * listener also fires SIGNED_OUT, providing a second clearing path.
   *
   * On failure: does NOT clear local session state — the user may still
   * be authenticated server-side, and clearing the UI would give a false
   * sense of having signed out. The caller should show an error message.
   */
  signOut: () => Promise<{ success: boolean; error?: string }>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [retryKey, setRetryKey] = React.useState(0);

  // On mount, resolve the Supabase session with a hard upper bound. A stalled
  // getUser/profile/role request must never leave every authenticated route
  // behind an infinite workspace loader.
  React.useEffect(() => {
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    setIsLoading(true);
    setAuthError(null);

    async function init() {
      try {
        // Start the deadline before loading the auth service itself, so even
        // a stalled dynamic import cannot keep the route on a splash screen.
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error("Authentication is taking longer than expected. Check your connection and try again.")),
            12_000,
          );
        });
        const sessionPromise = (async () => {
          const { getCurrentSession } = await import("@/lib/supabase/auth-service");
          return getCurrentSession();
        })();
        const supabaseSession = await Promise.race([sessionPromise, timeoutPromise]);
        if (!cancelled) {
          setSession(supabaseSession ? { ...supabaseSession, authenticated: true } : null);
          setAuthError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setSession(null);
          // Exception messages may include backend/schema details. Keep the
          // session error actionable without reflecting internal diagnostics.
          setAuthError("Could not verify your session. Check your connection and try again.");
        }
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (!cancelled) setIsLoading(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [retryKey]);

  React.useEffect(() => {
    const handleAvatarUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ avatarUrl?: string | null }>).detail;
      if (!detail || !("avatarUrl" in detail)) return;
      setSession((current) => current ? { ...current, avatarUrl: detail.avatarUrl ?? null } : current);
    };
    window.addEventListener("netlodge:avatar-updated", handleAvatarUpdated);
    return () => window.removeEventListener("netlodge:avatar-updated", handleAvatarUpdated);
  }, []);
  const retrySession = React.useCallback(() => {
    setRetryKey((value) => value + 1);
  }, []);

  // Listen for Supabase auth state changes.
  React.useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    async function setupListener() {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const { data } = supabase.auth.onAuthStateChange((event, authSession) => {
          if (event === "SIGNED_OUT") {
            setSession(null);
            return;
          }

          // Do not await Supabase auth methods inside onAuthStateChange.
          // Supabase holds an internal auth lock while invoking this callback;
          // calling getUser() here can wait on that same lock and leave the
          // workspace loading state unresolved after a reload.
          if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && authSession?.user) {
            void Promise.resolve().then(async () => {
              try {
                const { getCurrentSession } = await import("@/lib/supabase/auth-service");
                const refreshed = await getCurrentSession();
                if (refreshed) {
                  setSession({ ...refreshed, authenticated: true });
                } else {
                  // A refreshed token with no active profile/role must not
                  // leave stale privileged UI state mounted in the browser.
                  setSession(null);
                }
                setAuthError(null);
              } catch {
                // Keep the last known session on transient refresh errors.
              }
            });
          }
        });
        unsubscribe = data.subscription.unsubscribe;
      } catch {
        // Supabase not configured — no listener
      }
    }

    setupListener();
    return () => {
      unsubscribe?.();
    };
  }, []);

  const signOut = React.useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      // supabase.auth.signOut() invalidates the server-side session and
      // clears the auth cookies. It returns { error } on failure.
      const { error } = await supabase.auth.signOut();
      if (error) {
        // Supabase returned an error — the session may still be active.
        // Do NOT clear local state; the user is still authenticated.
        return { success: false, error: "Unable to sign out right now. Please try again." };
      }
      // Success — clear local session state. The onAuthStateChange
      // listener (SIGNED_OUT event) also clears, providing a second path.
      setSession(null);
      return { success: true };
    } catch (err) {
      // Network or unexpected error — the session may still be active
      // server-side. Do NOT clear local state; show an error instead.
      return {
        success: false,
        error: "Unable to sign out right now. Check your connection and try again.",
      };
    }
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({ session, isLoading, authError, retrySession, signOut }),
    [session, isLoading, authError, retrySession, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}

export function useRequireRole(allowed: UserRole[]): AuthSession | null {
  const { session, isLoading } = useAuth();
  if (isLoading) return null;
  if (!session) return null;
  return allowed.includes(session.role) ? session : null;
}
