/**
 * Receives browser CSP violation reports.
 *
 * Reports are bounded and reduced to non-sensitive diagnostics before they
 * reach server logs. Query strings, fragments, report bodies and user data
 * are deliberately not retained.
 */
import { enforceRateLimit, getClientIp } from "@/lib/api/rate-limit";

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
  // CSP reports are anonymous and externally triggerable. Bound log volume
  // per client IP and fail closed if the distributed limiter is unavailable.
  const limited = await enforceRateLimit(`csp-report:${getClientIp(request)}`, "read", { failClosed: true });
  if (limited) return limited;

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_REPORT_BYTES) {
    return new Response(null, { status: 413 });
  }

  let payload: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_REPORT_BYTES) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(value);
    }
    const bodyBytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bodyBytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    payload = JSON.parse(new TextDecoder().decode(bodyBytes));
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
      directive: String(body["effective-directive"] ?? body.effectiveDirective ?? body["violated-directive"] ?? "unknown").slice(0, 100),
      blockedOrigin: safeOrigin(body["blocked-uri"] ?? body["blockedURL"]),
      documentPath: safePath(body["document-uri"] ?? body["documentURL"]),
      disposition: String(body.disposition ?? "enforce").slice(0, 20),
    });
  }

  return new Response(null, { status: 204 });
}
