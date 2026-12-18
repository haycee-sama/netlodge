import { NextResponse } from "next/server";
import { z } from "zod";
import { enforceRateLimit, getClientIp } from "@/lib/api/rate-limit";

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
  const clientIp = getClientIp(request);
  // This endpoint invokes a paid upstream model. Fail closed if distributed
  // throttling is unavailable rather than allowing unmetered anonymous spend.
  const limited = await enforceRateLimit(`chat:${clientIp}`, "read", { failClosed: true });
  if (limited) return limited;

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 16_384) {
    return NextResponse.json({ response: "Your message is too large. Please shorten it." }, { status: 413 });
  }

  let rawBody: unknown;
  try {
    // Enforce the limit on bytes actually received, not only Content-Length:
    // clients may omit or misstate that header.
    const reader = request.body?.getReader();
    if (!reader) {
      return NextResponse.json({ response: "Please send a valid chat message." }, { status: 400 });
    }
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > 16_384) {
        await reader.cancel();
        return NextResponse.json({ response: "Your message is too large. Please shorten it." }, { status: 413 });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawBody = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return NextResponse.json({ response: "Please send a valid chat message." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ response: "Please send a message of up to 1,000 characters." }, { status: 400 });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || "gpt-6-luna";
  if (!apiKey || !model) {
    return NextResponse.json({ response: supportFallback() }, { status: 503 });
  }

  const input = [
    ...parsed.data.history,
    { role: "user", content: parsed.data.message },
  ];

  try {
    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        instructions: SYSTEM_PROMPT,
        input,
        max_output_tokens: 500,
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!upstream.ok) {
      return NextResponse.json({ response: supportFallback() }, { status: 502 });
    }

    const payload = (await upstream.json()) as {
      output?: Array<{
        type?: string;
        content?: Array<{ type?: string; text?: string }>;
      }>;
    };
    const answer = (payload.output ?? [])
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content ?? [])
      .filter((item) => item.type === "output_text")
      .map((item) => item.text ?? "")
      .join("\n")
      .trim();

    if (!answer) {
      return NextResponse.json({ response: supportFallback() }, { status: 502 });
    }

    return NextResponse.json({ response: answer });
  } catch {
    return NextResponse.json({ response: supportFallback() }, { status: 502 });
  }
}
