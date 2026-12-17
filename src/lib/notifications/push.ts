/**
 * Web Push notification service.
 *
 * Uses the Web Push API (RFC 8291) with VAPID keys for authentication.
 *
 * Configuration:
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY — public VAPID key (client-side)
 *   VAPID_PRIVATE_KEY — private VAPID key (server-side only)
 *
 * Generate VAPID keys with:
 *   npx web-push generate-vapid-keys
 *
 * If VAPID keys are not set, push subscriptions are accepted but
 * notifications are not sent (dev mode).
 *
 * Server-only.
 */

import "server-only";

import { createClient as createServerClient } from "@/lib/supabase/server";
import { createBrowserClient } from "@supabase/ssr";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const VAPID_SUBJECT = process.env.NEXT_PUBLIC_SITE_URL ?? "https://netlodge.vercel.app";

export interface PushSubscriptionInput {
  endpoint: string;
  p256dhKey: string;
  authKey: string;
  userAgent?: string;
}

export interface SendPushInput {
  userId: string;
  title: string;
  body: string;
  url?: string;
  icon?: string;
  badge?: string;
  tag?: string;
}

/**
 * Subscribe the current user's device to push notifications.
 */
export async function subscribeToPush(input: PushSubscriptionInput): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  // Deactivate existing subscription for this endpoint (if any)
  await supabase
    .from("push_subscriptions")
    .update({ is_active: false })
    .eq("user_id", user.id)
    .eq("endpoint", input.endpoint);

  // Insert new active subscription
  const { error } = await supabase
    .from("push_subscriptions")
    .insert({
      user_id: user.id,
      endpoint: input.endpoint,
      p256dh_key: input.p256dhKey,
      auth_key: input.authKey,
      user_agent: input.userAgent ?? null,
      is_active: true,
    });

  if (error) return { success: false, error: "Could not update push notification settings. Please try again." };
  return { success: true };
}

/**
 * Unsubscribe the current user's device.
 */
export async function unsubscribeFromPush(endpoint: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };

  const { error } = await supabase
    .from("push_subscriptions")
    .update({ is_active: false })
    .eq("user_id", user.id)
    .eq("endpoint", endpoint);

  if (error) return { success: false, error: "Could not update push notification settings. Please try again." };
  return { success: true };
}

/**
 * Send a push notification to all of a user's active subscriptions.
 *
 * If VAPID keys are not configured, logs but does not send (dev mode).
 */
export async function sendPushNotification(input: SendPushInput): Promise<{ sent: number; failed: number }> {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.warn("[push] VAPID keys not configured — push notification not sent (dev mode)");
    return { sent: 0, failed: 0 };
  }

  // Dynamically import web-push (only when needed, only when configured)
  // The package is optional — installed via `bun add web-push` when push
  // notifications are enabled. Until then, the dynamic import fails gracefully.
  let webPush: any = null;
  try {
    // @ts-ignore — web-push is an optional dependency
    webPush = await import("web-push");
  } catch {
    console.warn("[push] web-push package not installed — skipping");
    return { sent: 0, failed: 0 };
  }

  webPush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

  const supabase = await createServerClient();
  const { data: subscriptions } = await supabase
    .from("push_subscriptions")
    .select("*")
    .eq("user_id", input.userId)
    .eq("is_active", true);

  if (!subscriptions || subscriptions.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const payload = JSON.stringify({
    title: input.title,
    body: input.body,
    url: input.url ?? "/",
    icon: input.icon ?? "/icon-192.png",
    badge: input.badge ?? "/icon-72.png",
    tag: input.tag,
  });

  let sent = 0;
  let failed = 0;

  for (const sub of subscriptions) {
    try {
      const pushSubscription = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh_key,
          auth: sub.auth_key,
        },
      };

      await webPush.sendNotification(pushSubscription, payload);
      sent++;

      // Update last_used_at
      await supabase
        .from("push_subscriptions")
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", sub.id);
    } catch (err) {
      failed++;
      const statusCode = (err as { statusCode?: number }).statusCode;

      // 410 Gone or 404 Not Found → subscription is no longer valid, deactivate
      if (statusCode === 410 || statusCode === 404) {
        await supabase
          .from("push_subscriptions")
          .update({ is_active: false })
          .eq("id", sub.id);
      }
    }
  }

  return { sent, failed };
}

/**
 * Get the VAPID public key for client-side subscription.
 */
export function getVapidPublicKey(): string | null {
  return VAPID_PUBLIC_KEY ?? null;
}
