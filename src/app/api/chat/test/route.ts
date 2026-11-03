import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const envApiKey = process.env.ZAI_API_KEY;
  const envBaseUrl = process.env.ZAI_BASE_URL;

  if (envApiKey) {
    const DEFAULT_BASE = "https://api.z.ai/api/paas/v4";
    const baseUrl = (envBaseUrl && /^https?:\/\//.test(envBaseUrl)) ? envBaseUrl : DEFAULT_BASE;

    // Try multiple model names — the Z.ai API may not recognize "glm-4"
    // but might accept "glm-4-flash", "glm-4-plus", etc.
    const modelNames = [
      ...(process.env.ZAI_MODEL ? [process.env.ZAI_MODEL] : []),
      "glm-4-flash", "glm-4-plus", "glm-4-air", "glm-4-airx",
      "glm-4-0520", "chatglm_turbo", "glm-4",
    ];

    let testReply: string | null = null;
    let workingModel: string | null = null;
    const errors: string[] = [];

    for (const modelName of modelNames) {
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${envApiKey}`,
          },
          body: JSON.stringify({
            model: modelName,
            messages: [
              { role: "system", content: "Respond with exactly: OK" },
              { role: "user", content: "test" },
            ],
          }),
        });

        const rawText = await res.text();
        let data: any;
        try { data = JSON.parse(rawText); } catch { data = {}; }

        if (data.error || !res.ok) {
          errors.push(`${modelName}: ${rawText.slice(0, 150)}`);
          continue;
        }

        testReply = data.choices?.[0]?.message?.content ??
          data.choices?.[0]?.delta?.content ??
          data.output?.text ?? data.result ?? null;
        workingModel = modelName;
        break;
      } catch (e: any) {
        errors.push(`${modelName}: ${e.message}`);
      }
    }

    if (testReply) {
      return NextResponse.json({
        configured: true,
        source: "env-vars",
        keyPresent: true,
        testResponse: testReply,
        baseUrl,
        model: workingModel,
        message: `✅ Chat widget AI is working! Model: ${workingModel}, endpoint: ${baseUrl}. Set ZAI_MODEL=${workingModel} in Vercel env vars to lock it in.`,
      });
    }

    return NextResponse.json({
      configured: false,
      source: "env-vars",
      keyPresent: true,
      baseUrl,
      triedModels: modelNames,
      errors,
      message: `❌ Tried ${modelNames.length} models at ${baseUrl}. All failed. Errors: ${errors.join(" | ")}`,
    });
  }

  // No env vars
  try {
    const ZAI = (await import("z-ai-web-dev-sdk")).default;
    await ZAI.create();
    return NextResponse.json({ configured: true, source: "config-file", message: "✅ Configured via .z-ai-config file (local dev only)." });
  } catch {
    return NextResponse.json({
      configured: false,
      source: "none",
      message: "❌ Set ZAI_API_KEY in Vercel env vars.",
    });
  }
}
