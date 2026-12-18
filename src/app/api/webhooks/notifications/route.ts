import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Resend } from "resend";
import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 128 * 1024;

function safeEqualHexOrBase64(expected: Buffer, supplied: string): boolean {
  const candidates: Buffer[] = [];
  try {
    if (/^[a-f0-9]{128}$/i.test(supplied)) candidates.push(Buffer.from(supplied, "hex"));
    const decoded = Buffer.from(supplied, "base64");
    if (decoded.length === expected.length) candidates.push(decoded);
  } catch { /* invalid encoding */ }
  return candidates.some((candidate) =>
    candidate.length === expected.length && timingSafeEqual(expected, candidate),
  );
}

function verifyTermiiSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest();
  return safeEqualHexOrBase64(expected, signature.trim());
}

export async function POST(request: Request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return NextResponse.json({ status: "payload_too_large" }, { status: 413 });
  }
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json({ status: "payload_too_large" }, { status: 413 });
  }

  const provider = request.nextUrl?.searchParams?.get("provider") ?? new URL(request.url).searchParams.get("provider");
  let event: any;
  let eventId = "";
  if (provider === "resend") {
    const secret = process.env.RESEND_WEBHOOK_SECRET;
    if (!secret) return NextResponse.json({ status: "webhook_not_configured" }, { status: 503 });
    try {
      const resend = new Resend(process.env.RESEND_API_KEY || "re_webhook_verification_only");
      event = resend.webhooks.verify({
        payload: rawBody,
        headers: {
          id: request.headers.get("svix-id") || "",
          timestamp: request.headers.get("svix-timestamp") || "",
          signature: request.headers.get("svix-signature") || "",
        },
        webhookSecret: secret,
      });
      eventId = request.headers.get("svix-id") || "";
    } catch {
      return NextResponse.json({ status: "invalid_signature" }, { status: 401 });
    }
  } else if (provider === "termii") {
    const signature = request.headers.get("x-termii-signature") || "";
    const secret = process.env.TERMII_WEBHOOK_SECRET || process.env.TERMII_API_KEY || "";
    if (!verifyTermiiSignature(rawBody, signature, secret)) {
      return NextResponse.json({ status: "invalid_signature" }, { status: 401 });
    }
    try { event = JSON.parse(rawBody); } catch {
      return NextResponse.json({ status: "invalid_payload" }, { status: 400 });
    }
    eventId = createHash("sha256").update(rawBody).digest("hex");
  } else {
    return NextResponse.json({ status: "unsupported_provider" }, { status: 400 });
  }

  let messageId = "";
  let eventType = "";
  let deliveryStatus: "delivered" | "failed" | null = null;
  if (provider === "resend") {
    eventType = typeof event?.type === "string" ? event.type : "";
    messageId = typeof event?.data?.email_id === "string" ? event.data.email_id : "";
    if (eventType === "email.delivered") deliveryStatus = "delivered";
    else if (["email.bounced", "email.complained", "email.failed", "email.suppressed"].includes(eventType)) deliveryStatus = "failed";
    else return NextResponse.json({ status: "ignored" }, { status: 200 });
  } else {
    eventType = typeof event?.status === "string" ? event.status : (typeof event?.type === "string" ? event.type : "");
    messageId = typeof event?.message_id === "string" ? event.message_id : "";
    const normalized = eventType.trim().toLowerCase();
    if (normalized === "delivered") deliveryStatus = "delivered";
    else if (["message failed", "dnd active on phone number", "rejected", "expired"].includes(normalized)) deliveryStatus = "failed";
    else if (normalized === "message sent") return NextResponse.json({ status: "accepted_pending_receipt" }, { status: 200 });
    else return NextResponse.json({ status: "ignored" }, { status: 200 });
  }

  if (!eventId || !messageId || !deliveryStatus) {
    return NextResponse.json({ status: "invalid_payload" }, { status: 400 });
  }

  const svc = serviceClient() as any;
  const { data, error } = await svc.rpc("apply_notification_delivery_webhook", {
    p_provider: provider,
    p_event_id: eventId,
    p_message_id: messageId,
    p_event_type: eventType.slice(0, 100),
    p_event_status: deliveryStatus,
  });
  if (error) {
    console.error("[notification-provider-webhook] persistence failed", { provider, code: error.code });
    return NextResponse.json({ status: "retry" }, { status: 503 });
  }
  if (data === "unmatched") {
    // Ask the provider to retry; its callback may race the sender's ID update.
    return NextResponse.json({ status: "delivery_not_yet_correlated" }, { status: 503 });
  }
  return NextResponse.json({ status: data === "duplicate_applied" ? "duplicate" : "recorded" }, { status: 200 });
}
