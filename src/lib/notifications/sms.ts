/**
 * SMS notification service — Termii integration.
 *
 * Sends SMS ONLY for critical events (booking confirmation, payment
 * failure, etc.). Marketing SMS is NEVER sent (NDPA compliance).
 *
 * Configuration:
 *   TERMII_API_KEY — Termii API key (https://termii.com/dashboard)
 *   TERMII_SENDER_ID — Sender ID (max 11 chars, alphanumeric)
 *
 * If TERMII_API_KEY is not set, SMS is logged but not sent (dev mode).
 * In production, SMS is required for critical notifications.
 *
 * Server-only. Never import from client components.
 */

import "server-only";

import { createClient as createServerClient } from "@/lib/supabase/server";
import type { SmsCategory } from "./sms-categories";

export interface SendSmsInput {
  userId?: string;
  phone: string;
  message: string;
  category: SmsCategory;
  metadata?: Record<string, unknown>;
}

export interface SendSmsResult {
  success: boolean;
  messageId?: string | null;
  logId?: string;
  error?: string;
}

const TERMII_API_URL = "https://api.ng.termii.com/api/sms/send";
const TERMII_API_KEY = process.env.TERMII_API_KEY;
const TERMII_SENDER_ID = process.env.TERMII_SENDER_ID ?? "NetLodge";

/**
 * Normalize a Nigerian phone number to international format (+234...).
 * Accepts: 08031234567, +2348031234567, 2348031234567
 * Returns: 2348031234567 (no + prefix, for Termii API)
 */
export function normalizeNigerianPhone(phone: string): string | null {
  const cleaned = phone.replace(/[\s\-()]/g, "");
  // Already in 234... format
  if (/^234\d{10}$/.test(cleaned)) return cleaned;
  // Starts with +234
  if (/^\+234\d{10}$/.test(cleaned)) return cleaned.slice(1);
  // Starts with 0 (local format)
  if (/^0\d{10}$/.test(cleaned)) return "234" + cleaned.slice(1);
  // Invalid
  return null;
}

/**
 * Send an SMS via Termii. Logs to sms_log table regardless of success.
 *
 * If TERMII_API_KEY is not configured, logs the SMS with status='queued'
 * but does not actually send (dev/test mode).
 */
export async function sendSms(input: SendSmsInput): Promise<SendSmsResult> {
  const normalizedPhone = normalizeNigerianPhone(input.phone);
  if (!normalizedPhone) {
    return { success: false, error: "Enter a valid Nigerian phone number." };
  }

  if (input.message.length > 918) {
    // Termii limit is 918 characters (7-bit GSM encoding)
    return { success: false, error: "Message too long (max 918 characters)" };
  }

  const supabase = await createServerClient();

  // Insert log row (queued status)
  const { data: logRow, error: logError } = await supabase
    .from("sms_log")
    .insert({
      user_id: input.userId ?? null,
      phone: normalizedPhone,
      message: input.message,
      category: input.category,
      status: "queued",
      provider: "termii",
      metadata: input.metadata ?? null,
    })
    .select("id")
    .single();

  if (logError || !logRow) {
    return { success: false, error: "SMS could not be queued. Please try again." };
  }

  const logId = logRow.id;

  // If Termii is not configured, leave as queued (dev mode)
  if (!TERMII_API_KEY) {
    console.warn(`[sms] TERMII_API_KEY not set — SMS ${logId} queued but not sent (dev mode)`);
    return { success: true, logId, messageId: null };
  }

  // Call Termii API
  try {
    const response = await fetch(TERMII_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: TERMII_API_KEY,
        to: normalizedPhone,
        from: TERMII_SENDER_ID,
        sms: input.message,
        type: "plain",
        channel: "generic",
      }),
    });

    const data = await response.json();

    if (!response.ok || data.code !== "ok") {
      // Update log as failed
      await supabase
        .from("sms_log")
        .update({
          status: "failed",
          failure_reason: `provider_rejected:${String(data.code ?? response.status).slice(0, 40)}`,
        })
        .eq("id", logId);

      return { success: false, logId, error: "SMS delivery failed. Please try again later." };
    }

    // Update log as sent
    await supabase
      .from("sms_log")
      .update({
        status: "sent",
        provider_message_id: data.message_id ?? null,
        sent_at: new Date().toISOString(),
      })
      .eq("id", logId);

    return { success: true, logId, messageId: data.message_id };
  } catch (err) {
    const errorCode = err instanceof Error ? err.name : "unknown_error";
    await supabase
      .from("sms_log")
      .update({ status: "failed", failure_reason: errorCode })
      .eq("id", logId);

    return { success: false, logId, error: "SMS delivery failed. Please try again later." };
  }
}

/**
 * Send a critical SMS to a user (looks up their phone from profiles).
 */
export async function sendCriticalSmsToUser(
  userId: string,
  message: string,
  category: SmsCategory,
  metadata?: Record<string, unknown>,
): Promise<SendSmsResult> {
  const supabase = await createServerClient();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("phone, first_name")
    .eq("id", userId)
    .single();

  if (error || !profile?.phone) {
    return { success: false, error: "User has no phone number on file" };
  }

  return sendSms({
    userId,
    phone: profile.phone,
    message,
    category,
    metadata,
  });
}
