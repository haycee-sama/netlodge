/**
 * OpenAPI — reusable response components (envelope + error codes).
 * ===========================================================================
 * These describe the EXISTING NetLodge response contract, defined in
 * `src/lib/api/errors.ts` (`ApiSuccessBody`, `ApiErrorBody`, `API_ERROR_CODES`,
 * `statusFor`) and emitted by `src/lib/api/response.ts` (`ok`, `created`,
 * `fail`, `withErrorHandling`). This module re-declares that contract as Zod
 * schemas for OpenAPI generation; it does NOT change the runtime envelope.
 *
 * Two things MUST stay in sync with `errors.ts`, and are guarded by drift
 * tests in `generator.test.ts`:
 *   1. The set of error `code` strings (compared against `API_ERROR_CODES`).
 *   2. The `code → status` mapping (compared against `statusFor`).
 *
 * The pagination `meta` shape (`{ page, perPage, total }` — note: NO
 * `totalPages` field anywhere in the codebase) is declared once here and
 * reused by every paginated list operation.
 */
import "./extend";
import { z } from "zod";
import type { ReferenceObject, SchemaObject } from "openapi3-ts/oas31";
import {
  API_ERROR_CODES,
  type ApiErrorCode,
  statusFor,
} from "@/lib/api/errors";

export type { ApiErrorCode };

/**
 * The complete, ordered list of error codes — derived directly from the
 * runtime `API_ERROR_CODES` table so the generated spec can NEVER drift from
 * the codes the server actually emits. `as const` preserves literal types.
 */
export const ERROR_CODES = Object.values(API_ERROR_CODES) as readonly ApiErrorCode[];

/** Pagination meta — matches `ApiSuccessBody["meta"]["pagination"]` exactly. */
export const paginationMetaSchema = z
  .object({
    page: z.number().int().min(1),
    perPage: z.number().int().min(1),
    total: z.number().int().min(0),
  })
  .openapi("PaginationMeta");

/** The `meta` wrapper (allows future non-pagination meta keys). */
export const metaSchema = z
  .object({
    pagination: paginationMetaSchema.optional(),
  })
  .openapi("ResponseMeta");

/**
 * A success envelope wrapper. Operations should reference the registered
 * component name (`ApiResponse`) and supply the inner `data` schema via
 * `z.data(...)`; the per-route data component is composed separately so the
 * generic envelope is not duplicated once per route.
 *
 * The success envelope is documented as a reusable component `ApiSuccessBody`
 * (the `{ data, meta? }` shape). Individual operations reference it.
 */
export const apiSuccessBodySchema = z
  .object({
    data: z.unknown(),
    meta: metaSchema.optional(),
  })
  .openapi("ApiSuccessBody");

/**
 * Error envelope — `{ error: { code, message, correlationId?, details? } }`.
 * The `code` is an enum of every value in `API_ERROR_CODES` so the generated
 * spec is an authoritative list of the codes clients can receive.
 */
export const apiErrorBodySchema = z
  .object({
    error: z
      .object({
        code: z.enum(ERROR_CODES as [ApiErrorCode, ...ApiErrorCode[]]),
        message: z.string(),
        correlationId: z.string().uuid().optional(),
        details: z.unknown().optional(),
      })
      .openapi("ApiError"),
  })
  .openapi("ApiErrorBody");

/**
 * Build an OpenAPI `{ $ref }` to a registered component by name. Used when a
 * response schema is composed in code rather than via `.openapi()`.
 */
export function ref(name: string): ReferenceObject {
  return { $ref: `#/components/schemas/${name}` };
}

/**
 * The standard error response set, keyed by HTTP status. Returns the
 * `{ description, content: { application/json: { schema: ApiErrorBody } } }`
 * object every operation can spread into its `responses`.
 *
 * `statusFor` is the single runtime mapping (errors.ts:49-79); this builds the
 * OpenAPI response map from it so the spec's documented error statuses match
 * the statuses the server actually returns for each code.
 */
export function errorResponsesFor(
  codes: readonly ApiErrorCode[],
): Record<string, { description: string; content: { "application/json": { schema: ReferenceObject } } }> {
  const out: Record<
    string,
    { description: string; content: { "application/json": { schema: ReferenceObject } } }
  > = {};
  for (const code of codes) {
    const status = String(statusFor(code));
    // One entry per status; multiple codes with the same status collapse into
    // one response object whose description enumerates the codes.
    if (!out[status]) {
      const codesAtStatus = ERROR_CODES.filter((c) => statusFor(c) === Number(status));
      out[status] = {
        description: `Error — code in: ${codesAtStatus.join(", ")}. ` +
          `See the \`ApiError.code\` enum for the full set. The body is the ` +
          `canonical \`{ error: { code, message, correlationId?, details? } }\` ` +
          `envelope. \`not_found\` responses conceal resource existence ` +
          `(message forced to "Resource not available").`,
        content: { "application/json": { schema: ref("ApiErrorBody") } },
      };
    }
  }
  return out;
}

/**
 * A success response object for a given status + data schema component name.
 * The data schema MUST already be registered with the generator (via
 * `.openapi("Name")`); pass its name here.
 */
export function successResponse(
  status: 200 | 201,
  dataComponentName: string,
  description: string,
): { description: string; content: { "application/json": { schema: SchemaObject } } } {
  return {
    description,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: {
            data: { $ref: `#/components/schemas/${dataComponentName}` },
            meta: { $ref: `#/components/schemas/ResponseMeta` },
          },
          required: ["data"],
        },
      },
    },
  };
}

/** A 204 No Content response (for delete/no-content operations). */
export function noContentResponse(description: string): { description: string } {
  return { description };
}
