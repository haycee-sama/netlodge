/**
 * Receives browser CSP violation reports.
 *
 * Reports are bounded and reduced to non-sensitive diagnostics before they
 * reach server logs. Query strings, fragments, report bodies and user data
 * are deliberately not retained.
 */
export const dynamic = "force-dynamic";

const MAX_REPORT_BYTES = 16 * 1024;

function safePath(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    return url.origin === "null" ? null : url.pathname.slice(0, 256);
  } catch {
    return null;
  }
}

function safeOrigin(value: unknown): string | null {
  if (typeof value !== "string" || !value || value === "inline" || value === "eval") {
    return typeof value === "string" ? value : null;
  }
  try {
    return new URL(value).origin.slice(0, 256);
  } catch {
    return "invalid-url";
  }
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_REPORT_BYTES) {
    return new Response(null, { status: 413 });
  }

  let payload: unknown;
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_REPORT_BYTES) {
      return new Response(null, { status: 413 });
    }
    payload = JSON.parse(rawBody);
  } catch {
    return new Response(null, { status: 400 });
  }

  const candidates = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && "csp-report" in payload
      ? [(payload as { "csp-report": unknown })["csp-report"]]
      : [payload];

  for (const candidate of candidates.slice(0, 10)) {
    if (!candidate || typeof candidate !== "object") continue;
    const report = candidate as Record<string, unknown>;
    const body = report.body && typeof report.body === "object"
      ? report.body as Record<string, unknown>
      : report;

    console.warn("[csp] policy violation", {
      directive: String(body["effective-directive"] ?? body["violated-directive"] ?? "unknown").slice(0, 100),
      blockedOrigin: safeOrigin(body["blocked-uri"] ?? body["blockedURL"]),
      documentPath: safePath(body["document-uri"] ?? body["documentURL"]),
      disposition: String(body.disposition ?? "enforce").slice(0, 20),
    });
  }

  return new Response(null, { status: 204 });
}
