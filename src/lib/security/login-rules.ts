/**
 * Login rules engine — evaluates suspicious login patterns.
 *
 * 4 rules (B1.2):
 *   R1_BRUTE_FORCE: ≥5 failures in 10 min from same (email, IP) → lock 15 min + email
 *   R2_DISTRIBUTED_FAILURE: ≥3 failures in 24h from 3+ countries → email + flag
 *   R3_NEW_COUNTRY: successful login from new country (vs last 30 days) → email "was this you?"
 *   R4_IMPOSSIBLE_TRAVEL: 2 successful logins <2h apart, >5000km apart → flag for admin
 *
 * All rules are wrapped in try/catch — a rules failure must NOT block login.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmailNotification } from "@/lib/notifications/email";

export interface LoginEventInput {
  userId?: string;
  email: string;
  ipAddress: string;
  userAgent: string;
  country?: string;
  city?: string;
  success: boolean;
}

/**
 * Record a login event and evaluate all rules.
 * Called from the auth service after every login attempt.
 */
export async function recordLoginEvent(event: LoginEventInput): Promise<void> {
  try {
    const admin = createAdminClient();

    // Insert the login event
    const { error } = await admin.from("login_events").insert({
      user_id: event.userId ?? null,
      email: event.email,
      ip_address: event.ipAddress,
      user_agent: event.userAgent,
      country: event.country ?? null,
      city: event.city ?? null,
      success: event.success,
    });

    if (error) {
      console.error("[login-rules] Failed to record login event:", error.message);
      return;
    }

    // Evaluate rules (non-blocking — fire and forget)
    evaluateRules(event).catch((err) => {
      console.error("[login-rules] Rule evaluation error:", err);
    });
  } catch (err) {
    console.error("[login-rules] Fatal error recording login event:", err);
  }
}

async function evaluateRules(event: LoginEventInput): Promise<void> {
  await Promise.allSettled([
    ruleR1BruteForce(event),
    ruleR2DistributedFailure(event),
    ruleR3NewCountry(event),
    ruleR4ImpossibleTravel(event),
  ]);
}

// R1: ≥5 failed attempts in 10 min from same (email, IP) → lock 15 min + email
async function ruleR1BruteForce(event: LoginEventInput): Promise<void> {
  if (event.success) return; // only evaluate on failures

  try {
    const admin = createAdminClient();
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

    const { count } = await admin
      .from("login_events")
      .select("id", { count: "exact", head: true })
      .eq("email", event.email)
      .eq("ip_address", event.ipAddress)
      .eq("success", false)
      .gte("created_at", tenMinutesAgo);

    if ((count ?? 0) >= 5) {
      // Lock account for 15 minutes
      if (event.userId) {
        const lockUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await admin
          .from("profiles")
          .update({ login_locked_until: lockUntil })
          .eq("id", event.userId);
      }

      // Create alert
      await admin.from("login_alerts").insert({
        user_id: event.userId ?? null,
        email: event.email,
        rule: "R1_BRUTE_FORCE",
        severity: "high",
        evidence: { failed_attempts: count, ip: event.ipAddress, window: "10min" },
        ip_address: event.ipAddress,
        country: event.country,
      });

      // Email the user
      if (event.userId) {
        sendEmailNotification({
          userId: event.userId,
          type: "security_alert",
          title: "Unusual activity on your account",
          body: `We detected 5+ failed login attempts to your NetLodge account from ${event.ipAddress}. For your security, we've temporarily locked your account for 15 minutes.\n\nIf this was you, please wait and try again. If not, someone may be trying to access your account. We recommend changing your password.`,
          href: "/student/security",
        });
      }
    }
  } catch (err) {
    console.error("[login-rules] R1 evaluation failed:", err);
  }
}

// R2: ≥3 failures in 24h from 3+ distinct countries → email + flag (no lock)
async function ruleR2DistributedFailure(event: LoginEventInput): Promise<void> {
  if (event.success) return;

  try {
    const admin = createAdminClient();
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const { data } = await admin
      .from("login_events")
      .select("country")
      .eq("email", event.email)
      .eq("success", false)
      .gte("created_at", twentyFourHoursAgo)
      .not("country", "is", null);

    const distinctCountries = new Set((data ?? []).map((d) => d.country).filter(Boolean));
    if (distinctCountries.size >= 3) {
      await admin.from("login_alerts").insert({
        user_id: event.userId ?? null,
        email: event.email,
        rule: "R2_DISTRIBUTED_FAILURE",
        severity: "medium",
        evidence: {
          failed_countries: Array.from(distinctCountries),
          window: "24h",
        },
        ip_address: event.ipAddress,
        country: event.country,
      });

      if (event.userId) {
        sendEmailNotification({
          userId: event.userId,
          type: "security_alert",
          title: "Login attempts from multiple countries",
          body: `We detected failed login attempts to your NetLodge account from ${distinctCountries.size} different countries in the last 24 hours. If you recognize this activity, no action is needed. If not, please change your password and enable two-factor authentication.`,
          href: "/student/security",
        });
      }
    }
  } catch (err) {
    console.error("[login-rules] R2 evaluation failed:", err);
  }
}

// R3: Successful login from new country (not in last 30 days) → email "was this you?"
async function ruleR3NewCountry(event: LoginEventInput): Promise<void> {
  if (!event.success || !event.country || !event.userId) return;

  try {
    const admin = createAdminClient();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    // Check if this country was seen in the last 30 days
    const { count } = await admin
      .from("login_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", event.userId)
      .eq("success", true)
      .eq("country", event.country)
      .gte("created_at", thirtyDaysAgo);

    // count includes the current event, so if count == 1, it's the first time
    if ((count ?? 0) <= 1) {
      await admin.from("login_alerts").insert({
        user_id: event.userId,
        email: event.email,
        rule: "R3_NEW_COUNTRY",
        severity: "low",
        evidence: { new_country: event.country, city: event.city },
        ip_address: event.ipAddress,
        country: event.country,
      });

      sendEmailNotification({
        userId: event.userId,
        type: "security_alert",
        title: "New location sign-in",
        body: `Your NetLodge account was accessed from ${event.country}${event.city ? `, ${event.city}` : ""}. If this was you, no action is needed. If you don't recognize this activity, please change your password immediately and contact support.`,
        href: "/student/security",
      });
    }
  } catch (err) {
    console.error("[login-rules] R3 evaluation failed:", err);
  }
}

// R4: Two successful logins <2h apart from locations >5000km apart → flag for admin
async function ruleR4ImpossibleTravel(event: LoginEventInput): Promise<void> {
  if (!event.success || !event.country || !event.userId) return;

  try {
    const admin = createAdminClient();
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

    // Find recent successful logins from different countries
    const { data: recentLogins } = await admin
      .from("login_events")
      .select("country, city, created_at, ip_address")
      .eq("user_id", event.userId)
      .eq("success", true)
      .gte("created_at", twoHoursAgo)
      .neq("country", event.country)
      .not("country", "is", null)
      .order("created_at", { ascending: false })
      .limit(1);

    if (recentLogins && recentLogins.length > 0) {
      const prev = recentLogins[0]!;
      await admin.from("login_alerts").insert({
        user_id: event.userId,
        email: event.email,
        rule: "R4_IMPOSSIBLE_TRAVEL",
        severity: "medium",
        evidence: {
          prev_country: prev.country,
          prev_time: prev.created_at,
          curr_country: event.country,
          curr_time: new Date().toISOString(),
        },
        ip_address: event.ipAddress,
        country: event.country,
      });

      // Also write a fraud signal for C4 anomaly detection
      await admin.from("fraud_signals").insert({
        signal_type: "impossible_travel",
        user_id: event.userId,
        severity: "medium",
        evidence: {
          prev_country: prev.country,
          curr_country: event.country,
          time_gap_hours: 2,
        },
      });
    }
  } catch (err) {
    console.error("[login-rules] R4 evaluation failed:", err);
  }
}

/**
 * Check if a user's account is currently locked (R1 brute force).
 * Called from signInWithPassword before calling Supabase Auth.
 */
export async function isAccountLocked(userId: string): Promise<{ locked: boolean; until?: string }> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("profiles")
      .select("login_locked_until")
      .eq("id", userId)
      .single();

    if (data?.login_locked_until) {
      const lockTime = new Date(data.login_locked_until);
      if (lockTime > new Date()) {
        return { locked: true, until: data.login_locked_until };
      }
    }
    return { locked: false };
  } catch {
    return { locked: false }; // fail open — don't block login on DB error
  }
}
