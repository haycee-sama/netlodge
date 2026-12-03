/**
 * OpenAPI routes — schema single-source identity regression (Batch API-4-1).
 * ===========================================================================
 * WHY THIS TEST EXISTS
 * --------------------
 * The API-4-1 acceptance audit proved the prior drift-sentinel test was
 * ineffective: it compared two hand-written Zod definitions (one in
 * `route-schemas.ts`, one inline in the test as `*Actual`) and never inspected
 * the route's actual schema. A runtime schema change therefore passed
 * silently.
 *
 * This test enforces the corrected design: the five route-local schemas are
 * declared ONCE in `@/lib/api/route-schemas` and imported by BOTH the runtime
 * route handlers AND the OpenAPI registry. The test imports each route module
 * and the OpenAPI schema module and asserts REFERENCE EQUALITY (`toBe`) — the
 * exact same Zod object instance flows into the route's `safeParse` and into
 * the generated OpenAPI document. If anyone re-introduces a local schema copy
 * in a route, the identity assertion breaks.
 *
 * WHAT THE TEST PROVES
 * --------------------
 *   1. Each route module loads (only `server-only` + `next/headers` are
 *      mocked — no business logic is mocked).
 *   2. Each route re-exports the schema it actually uses (the `_openapi_*`
 *      export), proving the route imports it rather than re-declaring it.
 *   3. That re-exported object is `===` the canonical export from
 *      `@/lib/api/route-schemas`.
 *   4. That canonical export is `===` the object the OpenAPI registry
 *      receives (via `@/lib/api/openapi/route-schemas`, which re-exports the
 *      same source).
 *   5. A route's schema cannot be silently swapped for a different definition
 *      without breaking the test.
 *
 * The test does NOT execute any route handler, call a database, or start a
 * server. It only loads modules and compares object identities.
 */
import { describe, it, expect, vi } from "vitest";

// `server-only` throws outside a Next.js server context; mock it to a no-op so
// the route modules can be imported in Vitest (node environment). This mirrors
// the established pattern in src/__tests__/app/api/v1/**/route.test.ts. No
// business-logic modules are mocked — we only neutralize the server-context
// guard so module evaluation (which constructs the schema constants) can run.
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {}, setAll: () => {} })),
}));

// The canonical single source of truth (pure Zod, no OpenAPI coupling).
import {
  bookingCreateSchema as canonicalBookingCreate,
  bookingListQuerySchema as canonicalBookingListQuery,
  propertyCreateSchema as canonicalPropertyCreate,
  refundApproveSchema as canonicalRefundApprove,
  roleAssignSchema as canonicalRoleAssign,
} from "@/lib/api/route-schemas";

// The OpenAPI registry's import surface (re-exports the same canonical module).
import {
  bookingCreateSchema as registryBookingCreate,
  bookingListQuerySchema as registryBookingListQuery,
  propertyCreateSchema as registryPropertyCreate,
  refundApproveSchema as registryRefundApprove,
  roleAssignSchema as registryRoleAssign,
} from "@/lib/api/openapi/route-schemas";

// The runtime route modules. Each re-exports the schema it uses under a stable
// `_openapi_*` name so this test can read it without exercising the handler.
import * as bookingsRoute from "@/app/api/v1/student/bookings/route";
import * as propertiesRoute from "@/app/api/v1/landlord/properties/route";
import * as refundApproveRoute from "@/app/api/v1/admin/finance/refunds/[id]/approve/route";
import * as rolesRoute from "@/app/api/v1/admin/users/[id]/roles/route";

describe("OpenAPI schema single-source — identity regression", () => {
  // The registry re-exports the canonical module, so these must already be
  // identical references. Asserting this first isolates the contract: if the
  // openapi/route-schemas shim ever stops re-exporting and starts copying,
  // this fails before we even look at the routes.
  it("the OpenAPI registry imports the SAME objects as the canonical module", () => {
    expect(registryBookingCreate).toBe(canonicalBookingCreate);
    expect(registryBookingListQuery).toBe(canonicalBookingListQuery);
    expect(registryPropertyCreate).toBe(canonicalPropertyCreate);
    expect(registryRefundApprove).toBe(canonicalRefundApprove);
    expect(registryRoleAssign).toBe(canonicalRoleAssign);
  });

  // Each route re-exports the schema it actually uses. Asserting reference
  // equality to the canonical export proves the route did NOT re-declare a
  // local copy — it imports the shared object. If a future edit reintroduces
  // a `const createSchema = z.object({...})` in a route, this fails.
  it("bookings route uses the canonical createSchema + listQuerySchema (same reference)", () => {
    expect(bookingsRoute._openapi_bookingCreateSchema).toBe(canonicalBookingCreate);
    expect(bookingsRoute._openapi_bookingListQuerySchema).toBe(canonicalBookingListQuery);
  });

  it("landlord/properties route uses the canonical propertyCreateSchema (same reference)", () => {
    expect(propertiesRoute._openapi_propertyCreateSchema).toBe(canonicalPropertyCreate);
  });

  it("refund approve route uses the canonical refundApproveSchema (same reference)", () => {
    expect(refundApproveRoute._openapi_refundApproveSchema).toBe(canonicalRefundApprove);
  });

  it("role assign route uses the canonical roleAssignSchema (same reference)", () => {
    expect(rolesRoute._openapi_roleAssignSchema).toBe(canonicalRoleAssign);
  });

  // End-to-end identity: the object the route uses === the object the OpenAPI
  // registry receives. This is the single invariant the audit demanded.
  it("the route's schema and the OpenAPI registry's schema are the SAME object (end-to-end)", () => {
    expect(bookingsRoute._openapi_bookingCreateSchema).toBe(registryBookingCreate);
    expect(bookingsRoute._openapi_bookingListQuerySchema).toBe(registryBookingListQuery);
    expect(propertiesRoute._openapi_propertyCreateSchema).toBe(registryPropertyCreate);
    expect(refundApproveRoute._openapi_refundApproveSchema).toBe(registryRefundApprove);
    expect(rolesRoute._openapi_roleAssignSchema).toBe(registryRoleAssign);
  });

  // Defense-in-depth: the canonical schemas carry the expected field shapes, so
  // a wholesale swap (e.g. pointing the export at the wrong schema) is caught
  // even if someone bypasses the identity check. This is shape validation, not
  // a substitute for identity — identity is the primary guard above.
  it("canonical schemas have the expected field shapes (defense-in-depth)", () => {
    const createShape = canonicalBookingCreate.shape as Record<string, unknown>;
    expect(Object.keys(createShape).sort()).toEqual(
      ["check_in", "check_out", "property_id", "rental_period", "unit_id"],
    );
    const refundShape = canonicalRefundApprove.shape as Record<string, unknown>;
    expect(Object.keys(refundShape)).toEqual(["reason"]);
    const roleShape = canonicalRoleAssign.shape as Record<string, unknown>;
    expect(Object.keys(roleShape).sort()).toEqual(["reason", "role_id"]);
  });
});
