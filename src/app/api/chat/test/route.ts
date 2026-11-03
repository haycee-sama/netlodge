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
    // Validate the base URL — if it's not a valid http(s) URL, use the default.
    // This handles the common mistake of setting ZAI_BASE_URL to a literal
    // placeholder string like "ZAI_BASE_URL" or leaving it empty.
    const DEFAULT_BASE = "https://api.z.ai/api/v1";
    const baseUrl = (envBaseUrl && /^https?:\/\//.test(envBaseUrl)) ? envBaseUrl : DEFAULT_BASE;

    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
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
          baseUrl,
          error: `API returned ${res.status}: ${errText.slice(0, 500)}`,
          message: "❌ ZAI_API_KEY is set but the API returned an error. Check that the key is valid.",
        });
      }
      const rawText = await res.text();
      let data: any;
      try { data = JSON.parse(rawText); } catch { data = { raw: rawText.slice(0, 500) }; }
      
      // Try multiple response formats — the Z.ai API might return content
      // in different locations depending on the endpoint version.
      const testReply =
        data.choices?.[0]?.message?.content ??
        data.choices?.[0]?.delta?.content ??
        data.output?.choices?.[0]?.message?.content ??
        data.output?.text ??
        data.result ??
        null;
      
      return NextResponse.json({
        configured: true,
        source: "env-vars",
        keyPresent: true,
        testResponse: testReply ?? "(empty)",
        baseUrl,
        rawResponsePreview: rawText.slice(0, 800),
        responseKeys: data ? Object.keys(data) : [],
        message: testReply
          ? "✅ Chat widget AI is configured and responding. The chat widget will return real AI responses."
          : "⚠️ API returned 200 but content field is empty. Check rawResponsePreview to see the response format. The /api/chat route will try multiple paths to find the content.",
      });
    } catch (e: any) {
      return NextResponse.json({
        configured: false,
        source: "env-vars",
        keyPresent: true,
        baseUrl,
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
