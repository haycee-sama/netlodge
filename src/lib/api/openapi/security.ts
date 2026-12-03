/**
 * OpenAPI — security schemes.
 * ===========================================================================
 * These describe the EXISTING NetLodge authentication model for the OpenAPI
 * spec. They are documentation only — they do NOT change, weaken, or replace
 * the server-side authorization helpers in `src/lib/auth/authorization.ts`
 * (PBAC + resource-scoped ownership/assignment checks backed by SQL RPCs and
 * RLS). The database remains the authoritative security boundary.
 *
 * Three schemes are registered, matching the three authentication patterns
 * observed across the application's API routes (see
 * API_4_IMPLEMENTATION_REPORT.md):
 *
 *   1. `SessionCookie` — the default for all `/api/v1/**` routes. The
 *      Supabase SSR session cookie authenticates the request; the resolved
 *      profile id drives RLS and `has_permission()` PBAC checks. No header
 *      value is sent by the client — the cookie is sent automatically. The
 *      scheme is declared as `type: apiKey` over the `Cookie` header so
 *      OpenAPI 3.1 can express it without modeling the full session lifecycle.
 *
 *   2. `PaystackWebhookSignature` — used only by `POST /api/webhooks/paystack`.
 *      Authentication is the `x-paystack-signature` header (HMAC-SHA512 of the
 *      raw body with the PAYSTACK_SECRET_KEY). No session, no permission.
 *
 *   3. `CronBearer` — used by `GET /api/cron/**` routes. A shared
 *      `CRON_SECRET` is sent via the `x-vercel-cron-auth` header OR the
 *      `Authorization: Bearer` header. No session, no permission.
 *
 * Permission codes (the dotted PBAC strings like `student.bookings.create`)
 * are documented per-operation via `OpenApiRouteRegistration.permission`,
 * not as OpenAPI scopes — OpenAPI scopes model OAuth2 delegation, which
 * NetLodge does not use. The permission metadata is carried in the
 * `x-netlodge-permission` vendor extension so consumers can see the real
 * authorization gate without misreading scopes.
 */
import "./extend";
import type { SecuritySchemeObject } from "openapi3-ts/oas31";

/**
 * The three registered security scheme names. Keep these stable — they are
 * referenced by name from `OpenApiRouteRegistration.security` and embedded in
 * the generated `openapi.json` `components.securitySchemes`.
 */
export const SECURITY_SCHEME_NAMES = {
  sessionCookie: "SessionCookie",
  paystackWebhook: "PaystackWebhookSignature",
  cronBearer: "CronBearer",
} as const;

export type SecuritySchemeName =
  (typeof SECURITY_SCHEME_NAMES)[keyof typeof SECURITY_SCHEME_NAMES];

/** All security schemes, keyed by their registered name. */
export const SECURITY_SCHEMES: Record<
  SecuritySchemeName,
  SecuritySchemeObject
> = {
  [SECURITY_SCHEME_NAMES.sessionCookie]: {
    type: "apiKey",
    in: "cookie",
    name: "sb-access-token",
    description:
      "Supabase SSR session cookie. The browser sends it automatically; " +
      "the server resolves the profile id from it and enforces RLS + PBAC " +
      "(has_permission). No client-supplied identity is trusted. This " +
      "scheme documents the cookie requirement; the actual cookie name is " +
      "the configured Supabase auth cookie.",
  },
  [SECURITY_SCHEME_NAMES.paystackWebhook]: {
    type: "apiKey",
    in: "header",
    name: "x-paystack-signature",
    description:
      "Paystack webhook HMAC-SHA512 signature of the raw request body, " +
      "computed with the PAYSTACK_SECRET_KEY. The server verifies the " +
      "signature (timing-safe), then independently re-verifies the " +
      "transaction via Paystack's verify endpoint before any state " +
      "transition. No session or permission applies.",
  },
  [SECURITY_SCHEME_NAMES.cronBearer]: {
    type: "apiKey",
    in: "header",
    name: "x-vercel-cron-auth",
    description:
      "Shared CRON_SECRET, sent either via the `x-vercel-cron-auth` header " +
      "or `Authorization: Bearer <secret>`. No session or permission. " +
      "Used by /api/cron/** routes invoked by the cron scheduler.",
  },
};

/**
 * A security requirement block (OpenAPI `security` entry). Maps a scheme
 * name to the empty array — our schemes are `apiKey`, which take no scopes.
 */
export type SecurityRequirement = Partial<
  Record<SecuritySchemeName, []>
>;

/** Convenience: the default session-cookie requirement for /api/v1/** routes. */
export const REQUIRE_SESSION_COOKIE: SecurityRequirement = {
  [SECURITY_SCHEME_NAMES.sessionCookie]: [],
};

/** Convenience: the Paystack-webhook requirement. */
export const REQUIRE_PAYSTACK_WEBHOOK: SecurityRequirement = {
  [SECURITY_SCHEME_NAMES.paystackWebhook]: [],
};

/** Convenience: the cron-bearer requirement. */
export const REQUIRE_CRON_BEARER: SecurityRequirement = {
  [SECURITY_SCHEME_NAMES.cronBearer]: [],
};

/** No security (an explicitly unauthenticated route). */
export const NO_SECURITY: SecurityRequirement = {};
