/**
 * OpenAPI — typed route registry.
 * ===========================================================================
 * The single, typed entry point for registering an existing NetLodge route
 * into the OpenAPI spec. Each registration captures the route's real
 * contract (path, method, authz, request body/query/path schemas, response
 * data schema, error codes) and the exact source file it documents, so the
 * generated spec is traceable to the implementation it describes.
 *
 * DESIGN — purely additive, zero runtime drift:
 *   - Shared schemas (`uuidSchema`, `paginationQuerySchema`) are IMPORTED
 *     directly from `@/lib/api/validation`, the same modules routes validate
 *     with. A change to a shared schema automatically updates the spec.
 *   - Route-local schemas (e.g. `createSchema` in the bookings route) live in
 *     the single source of truth `@/lib/api/route-schemas`, imported by BOTH
 *     the runtime route handlers and this registry. There is no documentation
 *     copy, so the spec and runtime validation cannot drift apart. The
 *     identity regression test in `routes.test.ts` asserts each schema the
 *     route uses is the exact object reference the OpenAPI registry receives.
 *   - No route handler is imported, called, or executed during generation.
 *     The spec is built from schemas + metadata only.
 *
 * The registry is consumed by `generate.ts`, which walks the registrations
 * and emits the OpenAPI 3.1 document via `OpenApiGeneratorV31`.
 */
import "./extend";
import { z } from "zod";
import type { SchemaObject, ReferenceObject } from "openapi3-ts/oas31";
import {
  OpenAPIRegistry,
  getRefId,
  type RouteConfig,
} from "@asteasolutions/zod-to-openapi";
import {
  SECURITY_SCHEME_NAMES,
  SECURITY_SCHEMES,
  type SecurityRequirement,
} from "./security";
import {
  apiSuccessBodySchema,
  apiErrorBodySchema,
  metaSchema,
  paginationMetaSchema,
  errorResponsesFor,
  successResponse,
  noContentResponse,
  type ApiErrorCode,
} from "./responses";

/**
 * The authorization model documented for a route. Mirrors the helpers in
 * `src/lib/auth/authorization.ts`:
 *   - `session`        → requireAuth / requirePermission / requirePermissionAnyOf
 *   - `webhook-hmac`   → Paystack signature verification (no session)
 *   - `cron-bearer`    → CRON_SECRET header check (no session)
 *   - `none`           → explicitly unauthenticated
 */
export type AuthModel =
  | { kind: "session"; permission?: string | string[]; mfaForRootAdmin?: boolean; accountActive?: boolean }
  | { kind: "webhook-hmac" }
  | { kind: "cron-bearer" }
  | { kind: "none" };

/** A single HTTP method registration for a path. */
export interface OpenApiRouteRegistration {
  /** The exact source file this registration documents, e.g.
   *  `src/app/api/v1/student/bookings/route.ts`. Used for drift tracking. */
  sourceFile: string;
  /** HTTP method. */
  method: "get" | "post" | "put" | "patch" | "delete";
  /** Path with OpenAPI-style {param} placeholders, e.g. `/api/v1/admin/finance/refunds/{id}/approve`. */
  path: string;
  /** One-line summary of what the route does. */
  summary: string;
  /** Longer description. */
  description: string;
  /** The authorization model + permission codes (documentation only). */
  auth: AuthModel;
  /** Request body Zod schema (POST/PUT/PATCH). Omit for GET/DELETE. */
  bodySchema?: z.ZodTypeAny;
  /** Query-string Zod schema (GET/list routes). */
  querySchema?: z.ZodTypeAny;
  /** Path-param Zod schema (routes with [id]). */
  paramsSchema?: z.ZodTypeAny;
  /** The success `data` payload Zod schema, registered as a component. */
  responseSchema: z.ZodTypeAny;
  /** HTTP status returned on success (200 or 201). Defaults to 200. */
  successStatus?: 200 | 201;
  /** The success response description. */
  successDescription: string;
  /** Error codes this route can emit (used to build the error response set). */
  errorCodes: readonly ApiErrorCode[];
  /** Optional request headers (e.g. Idempotency-Key). `schema` may be a Zod
   *  type or a plain OpenAPI SchemaObject (use the latter for simple header
   *  types to avoid the library wrapping the schema in a `{def}` object). */
  requestHeaders?: { name: string; description: string; required?: boolean; schema: z.ZodTypeAny | SchemaObject | ReferenceObject }[];
  /** Rate-limit tier documented for the route (informational). */
  rateLimitTier?: "read" | "mutation" | "expensive_read" | "public_read";
}

/**
 * The internal registry instance. Exposed read-only via `getRegistry()` so
 * the generator and tests can access it without allowing external mutation.
 */
const registry = new OpenAPIRegistry();

// --- Register the reusable components once (idempotent: this module is a
//     singleton). These populate #/components/schemas in the generated spec. ---
registry.register("ApiSuccessBody", apiSuccessBodySchema);
registry.register("ApiErrorBody", apiErrorBodySchema);
registry.register("ApiError", apiErrorBodySchema.shape.error);
registry.register("ResponseMeta", metaSchema);
registry.register("PaginationMeta", paginationMetaSchema);

// Register the three security schemes.
for (const [name, scheme] of Object.entries(SECURITY_SCHEMES)) {
  registry.registerComponent("securitySchemes", name, scheme);
}

/** Read-only handle to the underlying registry. */
export function getRegistry(): OpenAPIRegistry {
  return registry;
}

/**
 * The security requirement to attach to an operation, derived from its
 * `AuthModel`. `permission` codes are carried in the `x-netlodge-permission`
 * vendor extension, NOT as OAuth2 scopes (NetLodge has no OAuth2 layer).
 */
function securityFor(auth: AuthModel): {
  security: SecurityRequirement[];
  extensions: Record<string, unknown>;
} {
  switch (auth.kind) {
    case "session": {
      const extensions: Record<string, unknown> = {};
      if (auth.permission) extensions["x-netlodge-permission"] = auth.permission;
      if (auth.mfaForRootAdmin) extensions["x-netlodge-mfa-for-root-admin"] = true;
      if (auth.accountActive === false) extensions["x-netlodge-account-active-required"] = true;
      return {
        security: [{ [SECURITY_SCHEME_NAMES.sessionCookie]: [] }],
        extensions,
      };
    }
    case "webhook-hmac":
      return {
        security: [{ [SECURITY_SCHEME_NAMES.paystackWebhook]: [] }],
        extensions: { "x-netlodge-auth": "paystack-webhook-hmac" },
      };
    case "cron-bearer":
      return {
        security: [{ [SECURITY_SCHEME_NAMES.cronBearer]: [] }],
        extensions: { "x-netlodge-auth": "cron-bearer-secret" },
      };
    case "none":
      return { security: [], extensions: { "x-netlodge-auth": "none" } };
  }
}

/** Internal counter of registered operations (for the coverage report). */
const registeredSources = new Map<string, Set<string>>(); // sourceFile → set of "METHOD path"

/**
 * Register one route. Converts the typed registration into the library's
 * `RouteConfig` and adds it to the registry. The response `data` schema is
 * registered as a named component so operations reference it by `$ref`.
 */
export function registerRoute(reg: OpenApiRouteRegistration): void {
  // The response data schema MUST carry a .openapi("Name") ref id so it is
  // registered as a named component. We register it explicitly under that
  // exact name (the ref id) so the operation's `$ref` resolves. Deriving the
  // name from the ref id (rather than auto-generating one) guarantees a
  // single, non-duplicated component per schema.
  const dataComponentName = getRefId(reg.responseSchema);
  if (!dataComponentName) {
    throw new Error(
      `registerRoute(${reg.method.toUpperCase()} ${reg.path}): responseSchema must carry a ` +
        `.openapi("ComponentName") ref id so it registers as a named component. ` +
        `See src/lib/api/openapi/routes.ts for examples.`,
    );
  }
  registry.register(dataComponentName, reg.responseSchema);

  const { security, extensions } = securityFor(reg.auth);
  const successStatus = reg.successStatus ?? 200;

  const routeConfig: RouteConfig = {
    method: reg.method,
    path: reg.path,
    summary: reg.summary,
    description: reg.description,
    tags: tagsFor(reg),
    ...extensions,
    security,
    ...(reg.rateLimitTier
      ? { "x-netlodge-rate-limit-tier": reg.rateLimitTier }
      : {}),
    ...(reg.requestHeaders?.length
      ? {
          // Cast `as never`: the library's RouteConfig.parameters expects the
          // oas30 ParameterObject shape; our SchemaObject is the oas31 shape.
          // They are structurally compatible at runtime (the library converts
          // both), but TS sees them as distinct nominal types. This is a
          // documentation-only structure; no runtime behavior depends on it.
          parameters: reg.requestHeaders.map((h) => ({
            name: h.name,
            in: "header" as const,
            required: h.required ?? false,
            description: h.description,
            schema: h.schema,
          })) as never,
        }
      : {}),
    request: {
      ...(reg.bodySchema
        ? {
            body: {
              required: true,
              content: { "application/json": { schema: reg.bodySchema } },
            },
          }
        : {}),
      ...(reg.paramsSchema ? { params: reg.paramsSchema as never } : {}),
      ...(reg.querySchema ? { query: reg.querySchema as never } : {}),
    },
    responses: {
      [String(successStatus)]: successResponse(
        successStatus,
        dataComponentName,
        reg.successDescription,
      ),
      ...errorResponsesFor(reg.errorCodes),
    },
  };

  registry.registerPath(routeConfig);

  // Track provenance for the coverage report.
  const key = `${reg.method.toUpperCase()} ${reg.path}`;
  const set = registeredSources.get(reg.sourceFile) ?? new Set<string>();
  set.add(key);
  registeredSources.set(reg.sourceFile, set);
}

/** Derive tags from the path's first domain segment (e.g. `student`, `admin`, `cron`). */
function tagsFor(reg: OpenApiRouteRegistration): string[] {
  const parts = reg.path.replace(/^\/api\//, "").split("/").filter(Boolean);
  if (parts.length === 0) return ["root"];
  const first = parts[0];
  if (first === "v1" && parts.length > 1) return [parts[1]];
  return [first];
}

/** Return the count of registered operations and the source files that registered them. */
export function getRegistrationStats(): {
  operationCount: number;
  sourceFiles: string[];
  operationsBySource: Record<string, string[]>;
} {
  const operationsBySource: Record<string, string[]> = {};
  let operationCount = 0;
  for (const [source, ops] of registeredSources) {
    operationsBySource[source] = [...ops].sort();
    operationCount += ops.size;
  }
  return {
    operationCount,
    sourceFiles: [...registeredSources.keys()].sort(),
    operationsBySource,
  };
}

export { noContentResponse };
