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
    const DEFAULT_BASE = "https://api.z.ai/api/paas/v4";
    const baseUrl = (envBaseUrl && /^https?:\/\//.test(envBaseUrl)) ? envBaseUrl : DEFAULT_BASE;
    const urlsToTry = baseUrl === DEFAULT_BASE ? [DEFAULT_BASE] : [baseUrl, DEFAULT_BASE];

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
            messages: [
              { role: "system", content: "Respond with exactly: OK" },
              { role: "user", content: "test" },
            ],
            // No `thinking` param — /paas/v4 returns 500 with unknown params
          }),
        });

        const rawText = await res.text();
        let data: any;
        try { data = JSON.parse(rawText); } catch { data = { raw: rawText.slice(0, 500) }; }

        if (data.error || !res.ok) {
          // Don't just skip — return the error details so the user can debug
          return NextResponse.json({
            configured: false,
            source: "env-vars",
            keyPresent: true,
            baseUrl: tryUrl,
            model: process.env.ZAI_MODEL || "glm-4",
            httpStatus: res.status,
            rawResponsePreview: rawText.slice(0, 500),
            responseKeys: data ? Object.keys(data) : [],
            message: `❌ API at ${tryUrl} returned ${res.status}. Raw response: ${rawText.slice(0, 300)}`,
          });
        }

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
          baseUrl: tryUrl,
          model: process.env.ZAI_MODEL || "glm-4",
          message: testReply
            ? `✅ Chat widget AI is configured and responding (via ${tryUrl}, model: ${process.env.ZAI_MODEL || "glm-4"}).`
            : `⚠️ API returned 200 via ${tryUrl} but content field is empty. rawResponsePreview: ${rawText.slice(0, 300)}`,
        });
      } catch {
        continue;
      }
    }

    return NextResponse.json({
      configured: false,
      source: "env-vars",
      keyPresent: true,
      baseUrl,
      triedUrls: urlsToTry,
      error: "All API URLs returned errors. Check that ZAI_API_KEY is valid and ZAI_BASE_URL is correct.",
      message: "❌ Tried multiple endpoints. Visit https://z.ai/manage-apikey/apikey-list to verify your key.",
    });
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
