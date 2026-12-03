/**
 * OpenAPI generation — public barrel.
 * ===========================================================================
 * Single import surface for the OpenAPI toolchain. Importing from
 * `@/lib/api/openapi` triggers the Zod extension side-effect (via `extend`)
 * and exposes the registration + generation API.
 *
 * Typical usage (generation script or test):
 *   import { registerOpenApiSlice, generateDocument } from "@/lib/api/openapi";
 *   registerOpenApiSlice();
 *   const doc = generateDocument();
 */
export { registerRoute, getRegistrationStats, getRegistry } from "./registry";
export type {
  OpenApiRouteRegistration,
  AuthModel,
} from "./registry";
export { registerOpenApiSlice } from "./routes";
export { generateDocument } from "./generate";
export {
  validateOpenApiDocument,
  assertValidOpenApiDocument,
} from "./validate";
export type {
  OpenApiValidationResult,
  OpenApiValidationFinding,
} from "./validate";
export {
  computeRouteInventory,
  BUSINESS_ROUTE_EXCLUSIONS,
} from "./inventory";
export type { RouteInventory } from "./inventory";
export {
  SECURITY_SCHEME_NAMES,
  SECURITY_SCHEMES,
  REQUIRE_SESSION_COOKIE,
  REQUIRE_PAYSTACK_WEBHOOK,
  REQUIRE_CRON_BEARER,
} from "./security";
export type { SecuritySchemeName, SecurityRequirement } from "./security";
export {
  ERROR_CODES,
  paginationMetaSchema,
  apiSuccessBodySchema,
  apiErrorBodySchema,
  errorResponsesFor,
} from "./responses";
