"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/lib/types";
import { activeRoleExpiryFilter, resolvePrimaryRole } from "@/lib/auth/role-resolution";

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
  avatarUrl: string | null;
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

  // Note: server-side brute-force protection (login_events / login_alerts /
  // fraud_signals tables + /api/auth/check-lockout + /api/auth/record-login
  // routes) was never implemented — see Phase 0 finding #25. Supabase Auth's
  // built-in rate limiting + the client-side auth-rate-limit.ts throttle
  // provide defense-in-depth. The dead fetch() calls were removed in Phase 1.

  try {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      recordAuthAttempt("login", false);
      return { success: false, error: "Unable to complete that authentication request. Please check your details and try again." };
    }

    if (!data.user) {
      recordAuthAttempt("login", false);
      return { success: false, error: "No user returned" };
    }

    // Success — reset the rate limit counter
    recordAuthAttempt("login", true);

    // Fetch the user's profile (account_status is the real column; the
    // old code queried a non-existent `status` column, which silently
    // failed and made the suspended-account check dead code).
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, first_name, last_name, avatar_url, account_status")
      .eq("auth_user_id", data.user.id)
      .maybeSingle();

    if (profileError || !profile) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: "We couldn't load your NetLodge account profile. Please try again or contact support@netlodge.ng.",
      };
    }

    // Fail closed: only explicitly active accounts may establish a session.
    if (profile.account_status !== "active") {
      await supabase.auth.signOut();
      return {
        success: false,
        error: profile.account_status === "suspended"
          ? "Your account has been suspended. Please contact support@netlodge.ng if you believe this is an error."
          : "Your account is not active. Please contact support@netlodge.ng for assistance.",
      };
    }

    // Resolve the user's role from the actual user_roles → roles join.
    // The old code did `.select("role")` which queried a non-existent
    // `role` column on `user_roles` (the table has `role_id`, not `role`)
    // — PostgREST returned an error, `roles` was null, and every user
    // silently fell back to "student". Phase 1 fix: join through roles.name.
    // Only active, non-expired assignments may influence dashboard routing.
    const profileId = profile?.id;
    let matchedRole: UserRole | null = null;
    if (profileId) {
      const { data: roleRows, error: roleLookupError } = await supabase
        .from("user_roles")
        .select("roles(name)")
        .eq("user_id", profileId)
        .eq("status", "active")
        .or(activeRoleExpiryFilter());

      if (roleLookupError) {
        await supabase.auth.signOut();
        return {
          success: false,
          error: "We couldn't verify your account access. Please try again or contact support@netlodge.ng.",
        };
      }

      const roleNames = (roleRows ?? []).flatMap((row) => {
        const relation = row.roles as { name?: string | null } | { name?: string | null }[] | null;
        const roles = Array.isArray(relation) ? relation : relation ? [relation] : [];
        return roles.map((role) => role?.name).filter((name): name is string => Boolean(name));
      });
      matchedRole = resolvePrimaryRole(roleNames);
    }

    // If no active role could be resolved, fail explicitly rather than
    // silently default to student. A user without roles is in an
    // inconsistent state and should be told to contact support.
    if (!matchedRole) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: "Your account has no active role assignment. Please contact support@netlodge.ng.",
      };
    }

    // Normalize DB role names to TS UserRole names:
    //   support_admin → support_staff
    //   (no property_manager role exists in the DB catalogue — if the
    //    value ever appears, treat it as 'manager'.)
    const role = matchedRole as UserRole;

    return {
      success: true,
      session: {
        userId: data.user.id,
        email: data.user.email ?? email,
        firstName: profile?.first_name ?? "",
        lastName: profile?.last_name ?? "",
        avatarUrl: profile?.avatar_url ?? null,
        role,
        issuedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      success: false,
      error: "Something went wrong. Please try again or contact support if the problem persists.",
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
  redirectPath?: string;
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
        ...(input.redirectPath ? { emailRedirectTo: `${window.location.origin}/callback?redirect=${encodeURIComponent(input.redirectPath)}` } : {}),
      },
    });

    if (error) {
      return { success: false, error: "Unable to complete that authentication request. Please check your details and try again." };
    }

    // The database auth-user trigger validates referral_code against the
    // trusted referral_codes table and creates immutable signup attribution.
    // Invalid/self-referral codes are ignored without blocking registration.

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: "Something went wrong. Please try again or contact support if the problem persists.",
    };
  }
}

/**
 * Sign in with Google OAuth.
 *
 * Redirects the browser to Google's consent screen. After consent,
 * Google redirects back to Supabase, which redirects to /callback.
 * The callback page exchanges the code for a session and redirects
 * to the user's dashboard.
 *
 * Requires the Google provider to be enabled in the Supabase Dashboard
 * (Authentication → Providers → Google).
 */
export async function signInWithGoogle(redirectPath?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const redirectTo = `${window.location.origin}/callback${redirectPath ? `?redirect=${encodeURIComponent(redirectPath)}` : ""}`;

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
      return { success: false, error: "Unable to complete that authentication request. Please check your details and try again." };
    }

    // The browser redirects to Google — this return is never reached
    // because signInWithOAuth does a full-page redirect.
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: "Unable to continue with Google sign-in. Please try again.",
    };
  }
}

export async function signOut(): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return { success: false, error: "Unable to complete that authentication request. Please check your details and try again." };
    }
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: "Unable to sign out right now. Please try again.",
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
      redirectTo: `${window.location.origin}/callback?next=/reset-password`,
    });

    if (error) {
      return { success: false, error: "Unable to complete that authentication request. Please check your details and try again." };
    }

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: "Something went wrong. Please try again or contact support if the problem persists.",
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
      return { success: false, error: "Unable to complete that authentication request. Please check your details and try again." };
    }

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: "Something went wrong. Please try again or contact support if the problem persists.",
    };
  }
}

/**
 * Get the current session from Supabase.
 * Returns null for a genuine signed-out or invalid-account state. Throws
 * lookup/network errors so AuthProvider can show a retryable session error.
 */
export async function getCurrentSession(): Promise<SupabaseSession | null> {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;
    if (!user) return null;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, first_name, last_name, avatar_url, account_status")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    // Missing profiles, profile-query failures and every non-active account
    // state fail closed. Do not silently turn an invalid profile into a
    // student session.
    if (profileError) throw profileError;
    if (!profile) {
      await supabase.auth.signOut();
      return null;
    }
    if (profile.account_status !== "active") {
      await supabase.auth.signOut();
      return null;
    }

    // Resolve the same unexpired active role assignments used at sign-in.
    const { data: roleRows, error: roleLookupError } = await supabase
      .from("user_roles")
      .select("roles(name)")
      .eq("user_id", profile.id)
      .eq("status", "active")
      .or(activeRoleExpiryFilter());

    if (roleLookupError) throw roleLookupError;
    const roleNames = (roleRows ?? []).flatMap((row) => {
      const relation = row.roles as { name?: string | null } | { name?: string | null }[] | null;
      const roles = Array.isArray(relation) ? relation : relation ? [relation] : [];
      return roles.map((role) => role?.name).filter((name): name is string => Boolean(name));
    });
    const role = resolvePrimaryRole(roleNames);
    if (!role) {
      await supabase.auth.signOut();
      return null;
    }

    return {
      userId: user.id,
      email: user.email ?? "",
      firstName: profile?.first_name ?? "",
      lastName: profile?.last_name ?? "",
      avatarUrl: profile?.avatar_url ?? null,
      role,
      issuedAt: new Date().toISOString(),
    };
  } catch (error) {
    // Let AuthProvider distinguish a failed session check from a genuine
    // signed-out state and offer a retry instead of redirecting to login.
    throw error;
  }
}
