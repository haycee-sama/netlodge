/**
 * Error message sanitization for user-facing display.
 *
 * PostgreSQL and Supabase errors often contain internal details like
 * table names, column names, constraint names, and schema info that
 * should never be shown to end users. This module converts raw error
 * messages into safe, user-friendly strings.
 *
 * Usage:
 *   import { sanitizeError } from "@/lib/utils/error-sanitize";
 *   toast.error("Could not save", { description: sanitizeError(e) });
 */

/**
 * Sanitize a raw error message for user-facing display.
 *
 * Strips:
 * - Table names (public.X, auth.X)
 * - Column names
 * - Constraint names
 * - Function/RPC names
 * - Schema details
 * - SQL syntax hints
 *
 * Replaces with friendly, actionable messages.
 */
export function sanitizeError(err: unknown): string {
  // Handle PostgrestError and other Supabase error objects that have a
  // .message property but are NOT instances of Error
  if (err && typeof err === "object" && "message" in err && typeof (err as any).message === "string") {
    return sanitizeMessage((err as any).message);
  }
  const raw = err instanceof Error ? err.message : String(err ?? "");
  return sanitizeMessage(raw);
}

/**
 * Sanitize a raw error string.
 */
export function sanitizeMessage(raw: string): string {
  // ── Secret redaction (runs FIRST, before any pattern matching) ──
  // If the error message contains anything that looks like a secret
  // (API keys, JWTs, Bearer tokens, connection strings), return a
  // generic message immediately. Never pass these through to the user.
  if (SECRET_PATTERNS.some((p) => p.test(raw))) {
    return "Something went wrong. Please try again or contact support if the problem persists.";
  }

  const lower = raw.toLowerCase();

  // Permission errors
  if (lower.includes("permission denied") || lower.includes("insufficient_privilege")) {
    if (lower.includes("table")) return "You don't have permission to perform this action. Please try logging in again.";
    if (lower.includes("function") || lower.includes("rpc")) return "This action is not available right now. Please try again later.";
    return "You don't have permission to perform this action.";
  }

  // RLS policy denials (rows simply don't match — not an error per se, but
  // sometimes surfaces as "row-level security policy")
  if (lower.includes("row-level security") || lower.includes("rls")) {
    return "You can only access your own data. If this persists, please contact support.";
  }

  // Not authenticated
  if (lower.includes("not authenticated") || lower.includes("jwt") || lower.includes("token")) {
    return "Your session has expired. Please log in again.";
  }

  // Duplicate key (unique constraint violation)
  if (lower.includes("duplicate key") || lower.includes("unique constraint")) {
    return "This record already exists. Try updating it instead of creating a new one.";
  }

  // Foreign key violation
  if (lower.includes("foreign key") || lower.includes("violates foreign key constraint")) {
    return "The referenced item doesn't exist. Please refresh and try again.";
  }

  // Check constraint violation
  if (lower.includes("check constraint") || lower.includes("violates check constraint")) {
    return "Some of the information provided is invalid. Please check your input and try again.";
  }

  // Not-null violation
  if (lower.includes("not-null constraint") || lower.includes("null value in column")) {
    return "A required field is missing. Please fill in all required fields.";
  }

  // Column does not exist
  if (lower.includes("column") && lower.includes("does not exist")) {
    return "Something went wrong on our end. Please try again or contact support if the problem persists.";
  }

  // Relation/table does not exist
  if (lower.includes("relation") && lower.includes("does not exist")) {
    return "Something went wrong on our end. Please try again or contact support if the problem persists.";
  }

  // Function does not exist
  if (lower.includes("function") && lower.includes("does not exist")) {
    return "This feature is not available. Please contact support.";
  }

  // Syntax errors
  if (lower.includes("syntax error") || lower.includes("invalid input syntax")) {
    return "Some of the information provided is in the wrong format. Please check your input.";
  }

  // Network errors
  if (lower.includes("network") || lower.includes("fetch") || lower.includes("failed to fetch")) {
    return "Network error. Please check your internet connection and try again.";
  }

  // Timeout
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "The request timed out. Please try again.";
  }

  // Rate limiting
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "You're doing this too quickly. Please wait a moment and try again.";
  }

  // If the error message contains database-y patterns, return generic message
  if (
    lower.includes("public.") ||
    lower.includes("auth.") ||
    lower.includes("storage.") ||
    lower.includes("schema") ||
    lower.includes("postgres") ||
    lower.includes("supabase") ||
    lower.includes("pg_") ||
    lower.includes("_kobo") ||
    lower.includes("_id") ||
    lower.includes("constraint") ||
    lower.includes("trigger") ||
    lower.includes("sequence") ||
    lower.includes("index")
  ) {
    return "Something went wrong. Please try again or contact support if the problem persists.";
  }

  // If the message is short and looks user-friendly, pass it through
  if (raw.length < 200 && !lower.includes("error:") && !lower.includes("detail:")) {
    return raw;
  }

  // Default fallback
  return "Something went wrong. Please try again.";
}

/**
 * Regex patterns that indicate a secret may be present in the error
 * message. If any match, the message is replaced with a generic string.
 * Never let API keys, JWTs, or tokens reach the user.
 */
const SECRET_PATTERNS: RegExp[] = [
  // Paystack keys: sk_live_..., sk_test_...
  /sk_(live|test)_[a-zA-Z0-9]{20,}/,
  // Supabase keys: sb_secret_..., sb_publishable_... (new format), or legacy sb.service_role...
  /sb_(secret|publishable)_[a-zA-Z0-9_-]{20,}/,
  /sb[a-z]*\.service_role[a-zA-Z0-9._-]{20,}/,
  // JWT tokens: eyJ... (three base64 segments separated by dots)
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  // Bearer tokens: Bearer <token>
  /[Bb]earer\s+[A-Za-z0-9_.\-]{20,}/,
  // Cloudinary API secrets: typically 20+ chars alphanumeric with hyphens
  /api_secret[=:]\s*[A-Za-z0-9_-]{15,}/,
  // Resend API keys: re_[a-zA-Z0-9]{8,}
  /re_[a-zA-Z0-9]{8,}/,
  // Generic long hex/base64 strings that look like secrets (40+ chars, no spaces)
  /\b[A-Za-z0-9+\/]{40,}={0,2}\b/,
  // Connection strings with embedded passwords
  /postgres(ql)?:\/\/[^:\s]+:[^@\s]+@/,
  /redis:\/\/[^:\s]+:[^@\s]+@/,
  // Authorization headers
  /[Aa]uthorization:\s*[Bb]earer\s+/,
];
