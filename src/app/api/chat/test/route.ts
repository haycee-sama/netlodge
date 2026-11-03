import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/chat/test
 *
 * Quick health check for the chat widget's AI backend. Returns:
 *   { configured: true/false, source: "env" | "config-file" | "none" }
 *
 * If configured: true, the chat widget will return real AI responses.
 * If configured: false, the chat widget falls back to canned help links.
 *
 * Usage:
 *   curl https://netlodge.vercel.app/api/chat/test
 *   OR just visit the URL in your browser.
 */
export async function GET(request: NextRequest) {
  const envApiKey = process.env.ZAI_API_KEY;
  const envBaseUrl = process.env.ZAI_BASE_URL;

  if (envApiKey) {
    // Try a minimal chat completion to verify the key works.
    // Uses fetch directly (the SDK's constructor is private).
    try {
      const res = await fetch(`${envBaseUrl || "https://api.z.ai/api/v1"}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${envApiKey}`,
          "X-Z-AI-From": "Z",
        },
        body: JSON.stringify({
          messages: [
            { role: "system", content: "Respond with exactly: OK" },
            { role: "user", content: "test" },
          ],
          thinking: { type: "disabled" },
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        return NextResponse.json({
          configured: false,
          source: "env-vars",
          keyPresent: true,
          error: `API returned ${res.status}: ${errText.slice(0, 200)}`,
          message: "❌ ZAI_API_KEY is set but the API returned an error. Check that the key is valid and the base URL is correct.",
        });
      }
      const data = await res.json();
      const testReply = data.choices?.[0]?.message?.content ?? "(empty)";
      return NextResponse.json({
        configured: true,
        source: "env-vars",
        keyPresent: true,
        testResponse: testReply,
        baseUrl: envBaseUrl || "https://api.z.ai/api/v1",
        message: "✅ Chat widget AI is configured and responding. The chat widget will return real AI responses.",
      });
    } catch (e: any) {
      return NextResponse.json({
        configured: false,
        source: "env-vars",
        keyPresent: true,
        error: e.message,
        message: "❌ ZAI_API_KEY is set but the test request failed (network error or invalid URL).",
      });
    }
  }

  // No env vars — check if .z-ai-config file exists (local dev only)
  try {
    const ZAI = (await import("z-ai-web-dev-sdk")).default;
    await ZAI.create();
    return NextResponse.json({
      configured: true,
      source: "config-file",
      keyPresent: true,
      message: "✅ Chat widget AI is configured via .z-ai-config file. This works in local dev but NOT on Vercel — set ZAI_API_KEY env var for production.",
    });
  } catch {
    return NextResponse.json({
      configured: false,
      source: "none",
      keyPresent: false,
      message: "❌ Chat widget AI is NOT configured. Set ZAI_API_KEY (and optionally ZAI_BASE_URL) in your Vercel environment variables. Until then, the chat widget shows canned fallback responses.",
      setupInstructions: {
        step1: "Get your Z.ai API key from your Z.ai dashboard/account settings",
        step2: "Go to Vercel → your project → Settings → Environment Variables",
        step3: "Add ZAI_API_KEY with your key value",
        step4: "Optionally add ZAI_BASE_URL (defaults to https://api.z.ai/api/v1)",
        step5: "Redeploy (push any commit or click Redeploy in Vercel)",
        step6: "Visit /api/chat/test again to verify",
      },
    });
  }
}
