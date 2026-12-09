import { NextResponse } from "next/server";
import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  message: z.string().trim().min(1).max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(1000),
      }).strict(),
    )
    .max(10)
    .default([]),
}).strict();

const SYSTEM_PROMPT = `
You are NetLodge's customer-support assistant for a Nigerian student-housing marketplace.
Help with general questions about finding accommodation, property listings, bookings,
payments, verification, safety, and how to contact support.

Be concise, friendly, and practical. Do not invent platform policies, fees, deadlines,
availability, payment status, booking status, or account-specific information. You cannot
access a user's account, booking, payment, verification case, or private records. When a
question requires account access or an official decision, direct the user to sign in and
use the relevant dashboard, /help, or /contact.

Never ask for passwords, one-time codes, card details, bank credentials, or identity
documents in chat. Do not claim to have performed actions or checked live records.
If unsure, say so and direct the user to official support.
`.trim();

function supportFallback() {
  return "I'm unable to reach the assistant service right now. Please visit /help or /contact for support. Don't share passwords, verification codes, or payment details in chat.";
}

export async function POST(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const clientIp =
    forwardedFor?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  const limited = await enforceRateLimit(`chat:${clientIp}`, "read");
  if (limited) return limited;

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 16_384) {
    return NextResponse.json({ response: "Your message is too large. Please shorten it." }, { status: 413 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ response: "Please send a valid chat message." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ response: "Please send a message of up to 1,000 characters." }, { status: 400 });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL;
  if (!apiKey || !model) {
    return NextResponse.json({ response: supportFallback() }, { status: 503 });
  }

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...parsed.data.history,
    { role: "user", content: parsed.data.message },
  ];

  try {
    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_completion_tokens: 500,
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!upstream.ok) {
      return NextResponse.json({ response: supportFallback() }, { status: 502 });
    }

    const payload: unknown = await upstream.json();
    const answer =
      payload &&
      typeof payload === "object" &&
      "choices" in payload &&
      Array.isArray(payload.choices) &&
      payload.choices[0] &&
      typeof payload.choices[0] === "object" &&
      "message" in payload.choices[0] &&
      payload.choices[0].message &&
      typeof payload.choices[0].message === "object" &&
      "content" in payload.choices[0].message &&
      typeof payload.choices[0].message.content === "string"
        ? payload.choices[0].message.content.trim()
        : "";

    if (!answer) {
      return NextResponse.json({ response: supportFallback() }, { status: 502 });
    }

    return NextResponse.json({ response: answer });
  } catch {
    return NextResponse.json({ response: supportFallback() }, { status: 502 });
  }
}
