/**
 * NetLodge API — Shared route-handler orchestration.
 * ===========================================================================
 * `apiHandler` codifies the convention already used by 180 of 191 API routes:
 *
 *   withErrorHandling(async () => {
 *     const { profileId } = await requirePermission(...);   // 1. auth
 *     const rl = await enforceRateLimit(...); if (rl) return rl;  // 2. rate-limit
 *     const parsed = schema.safeParse(...); if (!parsed.success) return fail(...);  // 3. validate
 *     const supabase = await createTypedClient();            // 4. business logic
 *     return ok(data);
 *   });
 *
 * It is a THIN orchestration layer built on top of the existing, unit-tested
 * helpers (withErrorHandling, ok/fail, require*, enforceRateLimit,
 * createTypedClient). It does NOT re-implement auth, RLS, or error mapping,
 * and it does NOT replace or weaken the database security boundary.
 *
 * Design doc: docs/api/API_1B_HANDLER_DESIGN.md
 *
 * Pilot scope (API-1B B3): 3 routes. Do NOT expand to other routes without
 * approval (directive B5).
 *
 * Server-only. Never import from a client component.
 */
import "server-only";

import type { NextResponse } from "next/server";
import type { ZodType } from "zod";

import { withErrorHandling, fail } from "@/lib/api/response";
import { enforceRateLimit, type LimitTier } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";
import { createRequestLogger } from "@/lib/api/logger";
import { readCorrelationId, CORRELATION_ID_HEADER } from "@/lib/api/correlation";
import {
  requireAuth,
  requirePermission,
  getCurrentUser,
  type AuthenticatedUser,
} from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

/** The typed SSR Supabase client (cookie session, RLS-respecting). */
export type SupabaseClient = Awaited<ReturnType<typeof createTypedClient>>;

/** Authorization mode. */
export type AuthMode = "required" | "optional" | "none";

/**
 * The context handed to the route's business-logic callback.
 * `user` is non-null when `auth` is "required"; nullable for "optional"/"none".
 */
export interface ApiContext<Auth extends AuthMode = "none"> {
  request: Request;
  /** Typed SSR Supabase client (cookie session → auth.uid() → RLS). */
  supabase: SupabaseClient;
  /** Resolved identity. Non-null for auth:"required"; nullable otherwise. */
  user: Auth extends "required" ? AuthenticatedUser : AuthenticatedUser | null;
  /** Validated JSON body (POST/PUT/PATCH) or null (GET/DELETE). */
  body: unknown;
  /** Validated query params (object) or empty object if no querySchema. */
  query: Record<string, unknown>;
  /** Parsed path params (e.g. { propertyId } from [propertyId]). */
  params: Record<string, string>;
  /** A stable correlation id for this request (for linking logs to responses). */
  correlationId: string;
}

export interface ApiHandlerOptions<Auth extends AuthMode = "none"> {
  /** Authorization mode. "required" → requireAuth/requirePermission; "optional" → getCurrentUser; "none" → skip. */
  auth: Auth;
  /** Permission code required (only with auth:"required"). Throws AuthError(403) if not held. */
  permission?: string;
  /** Rate-limit configuration. The key suffix is appended to the profile id (or ip: prefix for anonymous). */
  rateLimit?: { key: string; tier: LimitTier };
  /** Zod schema for the JSON body (POST/PUT/PATCH). Omit for GET/DELETE. */
  bodySchema?: ZodType;
  /** Zod schema for the query string. Omit to skip query validation. */
  querySchema?: ZodType;
}

export type ApiHandlerFn<Auth extends AuthMode = "none"> = (
  ctx: ApiContext<Auth>,
) => Promise<NextResponse>;

/**
 * Build a Next.js route-handler function from a business-logic callback.
 *
 * Orchestrates: error handling → auth → rate-limit → validation → business logic.
 * Delegates to the EXISTING helpers; does not re-implement auth, RLS, or error
 * mapping. The database remains the authoritative security boundary.
 *
 * The returned function has the signature Next.js expects for route handlers:
 *   (request: Request, ctx?: { params: Promise<Record<string,string>> | Record<string,string> })
 * Both the Promise-params (Next 15+) and plain-params forms are accepted; the
 * handler awaits params if needed.
 */
export function apiHandler<Auth extends AuthMode = "none">(
  options: ApiHandlerOptions<Auth>,
  handler: ApiHandlerFn<Auth>,
): (request: Request, nextCtx?: { params: Promise<Record<string, string>> | Record<string, string> }) => Promise<NextResponse> {
  return async (request, nextCtx) => {
    // API-3 Workstream A1: read the correlation id the proxy already stamped
    // onto the request header (preserving a valid client-suggested id, or a
    // fresh server id when none is present). This is the SAME id the proxy
    // used for any 401, so a request that passes the proxy and then fails
    // inside the handler shares one trace id end-to-end. A valid id is
    // preserved; an invalid/absent one is replaced (never trusted blindly).
    const correlationId = readCorrelationId(request.headers);
    // Ensure the request header carries the resolved id so any downstream
    // code (audit RPCs, getRequestContext) reading the header sees the same.
    request.headers.set(CORRELATION_ID_HEADER, correlationId);
    // Per-request logger bound to the correlationId. Used for debug-level
    // request tracing (success path) + passed to withErrorHandling so any
    // UNEXPECTED exception logs with the same id the client receives.
    const logger = createRequestLogger({ correlationId });
    const startedAt = Date.now();

    return withErrorHandling(
      async () => {
        // --- 1. Auth ---------------------------------------------------------
        let user: AuthenticatedUser | null = null;
        if (options.auth === "required") {
          user = options.permission
            ? await requirePermission(options.permission)
            : await requireAuth();
        } else if (options.auth === "optional") {
          user = await getCurrentUser();
        }

        // --- 2. Rate limit ---------------------------------------------------
        if (options.rateLimit) {
          const identityKey = user?.profileId
            ? user.profileId
            : `ip:${getClientIp(request)}`;
          const rl = await enforceRateLimit(
            `${identityKey}:${options.rateLimit.key}`,
            options.rateLimit.tier,
          );
          if (rl) return rl;
        }

        // --- 3. Params + validation -----------------------------------------
        let params: Record<string, string> = {};
        if (nextCtx?.params) {
          params =
            nextCtx.params instanceof Promise
              ? await nextCtx.params
              : nextCtx.params;
        }

        let body: unknown = null;
        if (options.bodySchema) {
          const raw = await request.json().catch(() => null);
          if (raw === null) {
            return fail("invalid_request", "Invalid JSON body");
          }
          const parsedBody = options.bodySchema.safeParse(raw);
          if (!parsedBody.success) {
            return fail("validation_failed", "Validation failed", {
              correlationId,
              details: parsedBody.error.issues,
            });
          }
          body = parsedBody.data;
        }

        let query: Record<string, unknown> = {};
        if (options.querySchema) {
          const url = new URL(request.url);
          const parsedQuery = options.querySchema.safeParse(
            Object.fromEntries(url.searchParams.entries()),
          );
          if (!parsedQuery.success) {
            return fail("validation_failed", "Invalid query parameters", {
              correlationId,
              details: parsedQuery.error.issues,
            });
          }
          query = parsedQuery.data as Record<string, unknown>;
        }

        // --- 4. Business logic ----------------------------------------------
        const supabase = await createTypedClient();
        const response = await handler({
          request,
          supabase,
          user: user as ApiContext<Auth>["user"],
          body,
          query,
          params,
          correlationId,
        });

        // Debug-level request-end trace. Only emitted at debug+ (dev default;
        // NOT emitted in production where the default level is `info`). This
        // gives local observability without flooding prod logs. Successful
        // requests are intentionally NOT logged at info+ (no excessive logging).
        const durationMs = Date.now() - startedAt;
        logger.debug("request completed", {
          method: request.method,
          route: new URL(request.url).pathname,
          status: response.status,
          durationMs,
          profileId: user?.profileId ?? null,
        });
        return response;
      },
      // Pass the per-request correlationId so an unexpected exception's log
      // entry shares the id returned to the client (link client report → log).
      { correlationId },
    );
  };
}
