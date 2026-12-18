import { createHmac, timingSafeEqual } from "node:crypto";

function decodeSignature(signature: string, expectedLength: number): Buffer[] {
  const candidates: Buffer[] = [];
  if (/^[a-f0-9]{128}$/i.test(signature)) candidates.push(Buffer.from(signature, "hex"));
  const base64 = Buffer.from(signature, "base64");
  if (base64.length === expectedLength) candidates.push(base64);
  return candidates;
}

/** Termii signs the exact raw JSON body with HMAC-SHA512. */
export function verifyTermiiWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest();
  return decodeSignature(signature.trim(), expected.length).some((candidate) =>
    candidate.length === expected.length && timingSafeEqual(expected, candidate),
  );
}

export function resendDeliveryOutcome(eventType: string): "delivered" | "failed" | null {
  if (eventType === "email.delivered" || eventType === "email.complained") return "delivered";
  if (["email.bounced", "email.failed", "email.suppressed"].includes(eventType)) return "failed";
  return null;
}

export function termiiDeliveryOutcome(status: string): "delivered" | "failed" | null {
  const normalized = status.trim().toLowerCase();
  if (normalized === "delivered") return "delivered";
  if (["dnd active on phone number", "message failed", "rejected", "expired"].includes(normalized)) return "failed";
  return null;
}


/** 9bits currently supports HTTP Basic webhook authentication, not signatures. */
export function verifyNineBitsWebhookBasicAuth(authorization: string, username: string, password: string): boolean {
  if (!authorization.startsWith("Basic ") || !username || !password) return false;
  let supplied = ""; try { supplied = Buffer.from(authorization.slice(6).trim(), "base64").toString("utf8"); } catch { return false; }
  const a = Buffer.from(supplied), b = Buffer.from(`${username}:${password}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function nineBitsDeliveryOutcome(status: string): "delivered" | "failed" | null {
  const value = status.trim().toLowerCase();
  if (value === "delivered") return "delivered";
  if (value === "failed" || value === "expired") return "failed";
  return null;
}
