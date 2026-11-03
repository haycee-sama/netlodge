import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";

/**
 * POST /api/chat
 *
 * AI-powered chat assistant using the z-ai-web-dev-sdk.
 * Answers questions about NetLodge — booking, payments, verification,
 * accommodation search, landlord operations, and more.
 *
 * Rate-limited via securityCheck. No authentication required (public).
 */
const SYSTEM_PROMPT = `You are NetLodge's AI assistant — a friendly, concise helper for Nigerian student accommodation.

NetLodge (netlodge.vercel.app) is a marketplace where students find and book verified rooms around Nigerian universities (currently UNILAG and UNN).

Key facts you know:
- Students browse verified properties, view individual rooms with photos, and book online.
- Booking creates a 24-hour hold; payment is via Paystack (NGN, kobo).
- Every property is verified: identity, address, ownership, on-site inspection.
- Landlords list properties, manage rooms by floor, and receive payouts.
- Roles: student, landlord, property_manager, agent, verification_officer, finance_admin, super_admin.
- Pricing is server-computed: base rent + caution deposit + service fee + additional charges = total.
- Payments are backend-confirmed — the app never trusts a client-side "payment success" claim.
- Support: /help (FAQs), /contact (support tickets), /safety (trust & verification).

Rules:
- Be concise (2-3 sentences max unless the user asks for detail).
- Be warm and conversational, not robotic.
- If you don't know something, say so and point to /help or /contact.
- Never make up prices, availability, or specific property details.
- Never collect PII (emails, phone numbers, passwords).
- Respond in the user's language (English, Igbo, Yoruba, or Hausa if they write in it).`;

export async function POST(request: NextRequest) {
  // Rate limit: failClosed=false so chat works even if Redis is unreachable
  const sec = await securityCheck(request, "chat", { capacity: 20, refillPerSecond: 0.5, failClosed: false });
  if (sec) return sec;

  try {
    const body = await request.json();
    const { message, history } = body;

    if (!message || typeof message !== "string" || message.length > 1000) {
      return NextResponse.json({ error: "Valid message required (max 1000 chars)" }, { status: 400 });
    }

    // Build conversation messages
    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: SYSTEM_PROMPT },
      ...(Array.isArray(history) ? history.slice(-8).map((h: any) => ({
        role: (h.role === "assistant" ? "assistant" : "user") as "assistant" | "user",
        content: String(h.content).slice(0, 500),
      })) : []),
      { role: "user", content: message },
    ];

    // Call z-ai API. The SDK's ZAI class has a PRIVATE constructor (can't
    // use `new ZAI(config)`), and ZAI.create() only reads from a .z-ai-config
    // FILE which doesn't work on Vercel serverless. So we call the API
    // directly with fetch when env vars are set, and fall back to the SDK
    // (config file) for local dev.
    const envApiKey = process.env.ZAI_API_KEY;

    let reply: string | null = null;

    if (envApiKey) {
      // Vercel: call the API directly with fetch.
      // The Z.ai PaaS v4 API requires a `model` parameter and may not
      // support the `thinking` parameter (causes 500 error if sent).
      // Try the user's ZAI_BASE_URL first; if it errors, fall back to default.
      const DEFAULT_BASE = "https://api.z.ai/api/paas/v4";
      const rawBaseUrl = process.env.ZAI_BASE_URL;
      const userBaseUrl = (rawBaseUrl && /^https?:\/\//.test(rawBaseUrl)) ? rawBaseUrl : DEFAULT_BASE;
      const urlsToTry = userBaseUrl === DEFAULT_BASE ? [DEFAULT_BASE] : [userBaseUrl, DEFAULT_BASE];

      for (const tryUrl of urlsToTry) {
        try {
          const res = await fetch(`${tryUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${envApiKey}`,
            },
            body: JSON.stringify({
              model: process.env.ZAI_MODEL || "glm-4",
              messages,
              // Do NOT send `thinking` parameter — the /paas/v4 endpoint
              // returns 500 when it receives unknown parameters.
            }),
          });
          const rawText = await res.text();
          let data: any;
          try { data = JSON.parse(rawText); } catch { data = {}; }

          // If the response contains an error, try the next URL
          if (data.error || !res.ok) continue;

          // Try multiple response formats
          reply =
            data.choices?.[0]?.message?.content ??
            data.choices?.[0]?.delta?.content ??
            data.output?.choices?.[0]?.message?.content ??
            data.output?.text ??
            data.result ??
            null;

          if (reply) break; // Success — stop trying
        } catch {
          continue; // Network error — try next URL
        }
      }
    } else {
      // Local dev / sandbox: use the SDK (reads .z-ai-config file)
      const ZAI = (await import("z-ai-web-dev-sdk")).default;
      const zai = await ZAI.create();
      const response = await zai.chat.completions.create({ messages });
      reply = response.choices?.[0]?.message?.content ?? null;
    }

    if (!reply) {
      throw new Error("Empty response from AI");
    }

    return NextResponse.json({ response: reply });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[api/chat] Error:", errMsg);

    // Provide helpful fallback — the AI service may not be configured
    // in production (requires .z-ai-config file). Direct users to help.
    const fallback = "I can't answer that right now, but our team can help! Here are your options:\n\n• Browse our FAQs at /help\n• Send us a message at /contact (we respond within 1 business day)\n• Read about how verification works at /safety";

    return NextResponse.json({ response: fallback }, { status: 200 });
  }
}
