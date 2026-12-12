/**
 * Safe post-auth navigation helpers.
 * Only same-origin application paths are accepted; external/protocol-relative
 * URLs and auth-loop destinations are rejected.
 */
export function safeReturnTo(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes(String.fromCharCode(92))) return fallback;
  try {
    const parsed = new URL(value, "https://netlodge.invalid");
    if (parsed.origin !== "https://netlodge.invalid") return fallback;
    if (/^\/(login|register|callback)(\/|$)/i.test(parsed.pathname)) return fallback;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}

export function authHref(path: "/login" | "/register", returnTo: string): string {
  const safe = safeReturnTo(returnTo, "/");
  return `${path}?redirect=${encodeURIComponent(safe)}`;
}
