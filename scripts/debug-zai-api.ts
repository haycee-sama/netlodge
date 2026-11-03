// Debug the Z.ai API response format
const baseUrl = "https://api.z.ai/api/paas/v4";
const apiKey = process.env.ZAI_API_KEY || "";

async function main() {
  console.log("Testing Z.ai API at:", baseUrl);
  console.log("Key present:", !!apiKey);
  
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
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
  
  console.log("\nStatus:", res.status, res.statusText);
  console.log("Content-Type:", res.headers.get("content-type"));
  
  const text = await res.text();
  console.log("\nRaw response (first 2000 chars):");
  console.log(text.slice(0, 2000));
  
  // Try to parse as JSON
  try {
    const json = JSON.parse(text);
    console.log("\n=== Parsed JSON keys ===");
    console.log(Object.keys(json));
    console.log("\n=== choices[0] ===");
    console.log(JSON.stringify(json.choices?.[0], null, 2));
    console.log("\n=== Full response structure ===");
    console.log(JSON.stringify(json, null, 2).slice(0, 3000));
  } catch {
    console.log("\n(Not JSON — see raw response above)");
  }
}
main().catch(e => console.error(e.message));
