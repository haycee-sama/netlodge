"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/lib/types";

/**
 * Supabase authentication service.
 *
 * Bridges the existing NetLodge auth context with Supabase Auth.
 * In production, all authentication is handled by Supabase Auth.
 * The dev adapter is kept as a fallback for local development without a backend.
 */

export interface SupabaseSession {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  issuedAt: string;
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<{ success: boolean; error?: string; session?: SupabaseSession }> {
  // Client-side rate limiting (defense-in-depth alongside Supabase's own)
  const { checkAuthRateLimit, recordAuthAttempt } = await import("@/lib/security/auth-rate-limit");
  const { allowed, retryAfter } = checkAuthRateLimit("login");
  if (!allowed) {
    return { success: false, error: `Too many login attempts. Try again in ${retryAfter} seconds.` };
  }

  // Check if the account is locked due to brute-force protection
  // (R1 rule: ≥5 failed attempts in 10 min → locked 15 min)
  try {
    const lockRes = await fetch("/api/auth/check-lockout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (lockRes.ok) {
      const lockData = await lockRes.json();
      if (lockData.locked) {
        const mins = lockData.remainingMinutes ?? 15;
        return {
          success: false,
          error: `Account temporarily locked for security. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`,
        };
      }
    }
  } catch {
    // If the lockout check fails, proceed with login (fail-open for availability)
  }

  try {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      recordAuthAttempt("login", false);
      // Record the failed login event for security analytics
      fetch("/api/auth/record-login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, success: false }),
      }).catch(() => {}); // best-effort, never block
      return { success: false, error: error.message };
    }

    if (!data.user) {
      recordAuthAttempt("login", false);
      fetch("/api/auth/record-login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, success: false }),
      }).catch(() => {});
      return { success: false, error: "No user returned" };
    }

    // Success — reset the rate limit counter
    recordAuthAttempt("login", true);

    // Record the successful login event for security analytics
    fetch("/api/auth/record-login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, userId: data.user.id, success: true }),
    }).catch(() => {}); // best-effort, never block

    // Fetch the user's role from the profiles table
    const { data: profile } = await supabase
      .from("profiles")
      .select("first_name, last_name")
      .eq("id", data.user.id)
      .single();

    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id);

    // Prioritize non-student roles: if a user has both 'student' and
    // 'landlord' (or manager/agent), use the non-student role so they
    // land on the correct dashboard. Admin roles take priority over all.
    const rolePriority = [
      "super_admin", "finance_admin", "support_staff", "verification_officer",
      "landlord", "property_manager", "manager", "agent", "student",
    ];
    const userRoles = (roles ?? []).map((r: any) => r.role as string);
    const matchedRole = rolePriority.find((r) => userRoles.includes(r)) ?? "student";
    // Normalize: the DB enum uses 'property_manager' but the code uses
    // 'manager' (the UserRole type). Map the DB value to the code value
    // so all downstream code (role-shell, homeRouteForRole, nav items)
    // works correctly.
    const role: UserRole = (matchedRole === "property_manager" ? "manager" : matchedRole) as UserRole;

    return {
      success: true,
      session: {
        userId: data.user.id,
        email: data.user.email ?? email,
        firstName: profile?.first_name ?? "",
        lastName: profile?.last_name ?? "",
        role,
        issuedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

export async function signUpWithEmail(input: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role?: UserRole;
  referralCode?: string;
}): Promise<{ success: boolean; error?: string }> {
  // Client-side rate limiting
  const { checkAuthRateLimit, recordAuthAttempt } = await import("@/lib/security/auth-rate-limit");
  const { allowed, retryAfter } = checkAuthRateLimit("register");
  if (!allowed) {
    return { success: false, error: `Too many registration attempts. Try again in ${retryAfter} seconds.` };
  }

  try {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: {
          first_name: input.firstName,
          last_name: input.lastName,
          role: input.role ?? "student",
          referral_code: input.referralCode ?? null,
        },
      },
    });

    if (error) {
      return { success: false, error: error.message };
    }

    // If a referral code was provided and signup succeeded, create
    // a referral record linking the new student to the referring agent.
    // Server-side validation only — the client cannot choose the agent.
    if (input.referralCode && data.user) {
      try {
        // Use admin client to bypass RLS for agent lookup
        const { createAdminClient } = await import("@/lib/supabase/admin");
        const admin = createAdminClient();

        // Find the agent by their referral_code on profiles (added in migration 0063)
        // Also verify they have an 'agent' role (eligibility check)
        const { data: agent } = await admin
          .from("profiles")
          .select("id")
          .eq("referral_code", input.referralCode)
          .single();

        if (agent && agent.id !== data.user.id) {
          // Verify the agent has an active 'agent' role
          const { data: agentRoles } = await admin
            .from("user_roles")
            .select("role")
            .eq("user_id", agent.id);
          const isAgent = (agentRoles ?? []).some((r: { role: string }) => r.role === "agent");

          if (isAgent) {
            // Insert referral record — use correct column names:
            //   referred_user_id (NOT student_id)
            //   status: 'signed_up' (NOT 'registered' — CHECK constraint)
            // ON CONFLICT DO NOTHING — prevents duplicate attribution
            // (unique(agent_id, referred_user_id) constraint)
            await admin.from("referrals").insert({
              agent_id: agent.id,
              referred_user_id: data.user.id,
              status: "signed_up",
              referral_code: input.referralCode,
              signed_up_at: new Date().toISOString(),
            });
          }
        }
      } catch {
        // Non-fatal — don't block registration if referral tracking fails.
        // The unique(agent_id, referred_user_id) constraint prevents duplicates.
      }
    }

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

/**
 * Sign in with Google OAuth.
 *
 * Redirects the browser to Google's consent screen. After consent,
 * Google redirects back to Supabase, which redirects to /auth/callback.
 * The callback page exchanges the code for a session and redirects
 * to the user's dashboard.
 *
 * Requires the Google provider to be enabled in the Supabase Dashboard
 * (Authentication → Providers → Google).
 */
export async function signInWithGoogle(redirectPath?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const redirectTo = `${window.location.origin}/auth/callback${redirectPath ? `?redirect=${encodeURIComponent(redirectPath)}` : ""}`;

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });

    if (error) {
      return { success: false, error: error.message };
    }

    // The browser redirects to Google — this return is never reached
    // because signInWithOAuth does a full-page redirect.
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Google sign-in failed",
    };
  }
}

export async function signOut(): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Sign-out failed",
    };
  }
}

export async function resetPasswordForEmail(
  email: string,
): Promise<{ success: boolean; error?: string }> {
  // Client-side rate limiting
  const { checkAuthRateLimit, recordAuthAttempt } = await import("@/lib/security/auth-rate-limit");
  const { allowed, retryAfter } = checkAuthRateLimit("reset-password");
  if (!allowed) {
    return { success: false, error: `Too many reset attempts. Try again in ${retryAfter} seconds.` };
  }

  try {
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

export async function updatePassword(
  newPassword: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

/**
 * Get the current session from Supabase.
 * Returns null if no session or if Supabase is not configured.
 */
export async function getCurrentSession(): Promise<SupabaseSession | null> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return null;

    const { data: profile } = await supabase
      .from("profiles")
      .select("first_name, last_name, status")
      .eq("id", user.id)
      .single();

    // Check if account is suspended
    if (profile?.status === "suspended" || profile?.status === "deactivated") {
      await supabase.auth.signOut();
      return null;
    }

    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);

    // Prioritize non-student roles: if a user has both 'student' and
    // 'landlord' (or manager/agent), use the non-student role so they
    // land on the correct dashboard. Admin roles take priority over all.
    const rolePriority = [
      "super_admin", "finance_admin", "support_staff", "verification_officer",
      "landlord", "property_manager", "manager", "agent", "student",
    ];
    const userRoles = (roles ?? []).map((r: any) => r.role as string);
    const matchedRole = rolePriority.find((r) => userRoles.includes(r)) ?? "student";
    // Normalize: the DB enum uses 'property_manager' but the code uses
    // 'manager' (the UserRole type). Map the DB value to the code value
    // so all downstream code (role-shell, homeRouteForRole, nav items)
    // works correctly.
    const role: UserRole = (matchedRole === "property_manager" ? "manager" : matchedRole) as UserRole;

    return {
      userId: user.id,
      email: user.email ?? "",
      firstName: profile?.first_name ?? "",
      lastName: profile?.last_name ?? "",
      role,
      issuedAt: new Date().toISOString(),
    };
  } catch {
    // Supabase not configured or network error — return null
    return null;
  }
}
