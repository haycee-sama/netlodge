/**
 * OpenAPI — route-local schemas (re-exported from the single source of truth).
 * ===========================================================================
 * The canonical route-local Zod schemas live in `@/lib/api/route-schemas` —
 * the single source of truth imported by BOTH the runtime route handlers and
 * this OpenAPI registry. This module re-exports them so the OpenAPI toolchain
 * has a stable import surface co-located with the other OpenAPI modules.
 *
 * There is NO documentation copy and NO second declaration here. The runtime
 * route and the OpenAPI registry receive the EXACT same Zod object reference,
 * so the documented contract and the runtime validation cannot drift apart:
 * a change to the schema changes both in the same edit.
 *
 * Shared primitives (`uuidSchema`, `paginationQuerySchema`) are imported by
 * `@/lib/api/route-schemas` directly from `@/lib/api/validation` — the same
 * module the routes validate with — so those cannot drift either.
 *
 * The identity regression test in `routes.test.ts` asserts reference equality
 * (`toBe`) between each schema imported here and the schema the route module
 * actually uses, so the single-source property is enforced by the test suite.
 */
export {
  bookingCreateSchema,
  bookingListQuerySchema,
  propertyCreateSchema,
  refundApproveSchema,
  roleAssignSchema,
} from "@/lib/api/route-schemas";
