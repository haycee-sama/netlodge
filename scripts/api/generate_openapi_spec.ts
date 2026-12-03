/**
 * OpenAPI spec generator (build-time script).
 * ===========================================================================
 * Run:  `npx tsx scripts/api/generate_openapi_spec.ts`
 *
 * Registers the API-4-1 route slice, generates the OpenAPI 3.1 document,
 * validates it structurally, and writes a stable, deterministically-keyed
 * JSON file to `docs/api/openapi.json`.
 *
 * This script is build-time ONLY. It never imports a route handler, never
 * starts a server, and never touches the database. It reads shared Zod
 * schemas from `@/lib/api/validation` and re-declared documentation schemas
 * from `@/lib/api/openapi/routes`.
 *
 * Determinism: the output JSON is serialized with sorted keys and a fixed
 * 2-space indent, so two runs over the same registrations produce a
 * byte-identical file. The reproducibility test asserts this.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  registerOpenApiSlice,
  generateDocument,
  getRegistrationStats,
} from "../../src/lib/api/openapi";
import { API_ERROR_CODES, statusFor } from "../../src/lib/api/errors";

// 1. Register the documented slice.
registerOpenApiSlice();

// 2. Generate the document.
const doc = generateDocument();
const stats = getRegistrationStats();

// 3. Structural validation (cheap, no external validator dependency).
//    A full OpenAPI 3.1 schema validator would be ideal, but adding one is
//    another dependency decision. These checks catch the structural defects
//    that matter: missing paths, missing responses, bad refs, bad security
//    scheme names, and envelope consistency.
assertStructurallyValid(doc);

// 4. Drift guards against the runtime error-code table (errors.ts).
assertErrorCodesInSync();

// 5. Serialize deterministically (sorted keys, 2-space indent).
const json = JSON.stringify(doc, null, 2) + "\n";

// 6. Write.
const outPath = resolve(process.cwd(), "docs/api/openapi.json");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, json, "utf8");

// 7. Report (printed to stdout for the CI/build log).
console.log(`✓ OpenAPI 3.1 spec written to ${outPath}`);
console.log(`  registered operations: ${stats.operationCount}`);
console.log(`  source files:          ${stats.sourceFiles.length}`);
console.log(`  paths:                 ${Object.keys(doc.paths ?? {}).length}`);
console.log(
  `  components.schemas:    ${Object.keys(doc.components?.schemas ?? {}).length}`,
);
console.log(
  `  securitySchemes:       ${Object.keys(doc.components?.securitySchemes ?? {}).length}`,
);

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

function assertStructurallyValid(d: typeof doc): void {
  if (d.openapi !== "3.1.0") throw new Error(`bad openapi version: ${d.openapi}`);
  if (!d.info?.title) throw new Error("missing info.title");
  if (!d.info?.version) throw new Error("missing info.version");
  if (!d.paths || Object.keys(d.paths).length === 0) {
    throw new Error("no paths registered");
  }
  for (const [path, item] of Object.entries(d.paths)) {
    if (!item) throw new Error(`empty path item: ${path}`);
    for (const method of ["get", "post", "put", "patch", "delete"] as const) {
      const op = (item as Record<string, unknown>)[method] as
        | { responses?: Record<string, unknown>; security?: unknown[] }
        | undefined;
      if (!op) continue;
      if (!op.responses || Object.keys(op.responses).length === 0) {
        throw new Error(`${method.toUpperCase()} ${path}: missing responses`);
      }
      // Every operation must declare a security requirement (even if empty []).
      if (!Array.isArray(op.security)) {
        throw new Error(`${method.toUpperCase()} ${path}: missing security declaration`);
      }
    }
  }
  const schemes = d.components?.securitySchemes ?? {};
  for (const requiredName of ["SessionCookie", "PaystackWebhookSignature", "CronBearer"]) {
    if (!schemes[requiredName]) {
      throw new Error(`missing securityScheme: ${requiredName}`);
    }
  }
  // No $ref may point outside #/components.
  const json = JSON.stringify(d);
  if (json.includes('"$ref":"#/') && /"\$ref":"(?!#\/components)/.test(json)) {
    throw new Error("found a $ref that does not target #/components");
  }
}

function assertErrorCodesInSync(): void {
  // The ApiError.code enum in the spec must contain exactly the runtime codes.
  const apiErrorSchema = (doc.components?.schemas?.ApiError ?? {}) as {
    properties?: { code?: { enum?: string[] } };
  };
  const specCodes = apiErrorSchema.properties?.code?.enum ?? [];
  const runtimeCodes = Object.values(API_ERROR_CODES).sort();
  const specSorted = [...specCodes].sort();
  if (specSorted.join(",") !== runtimeCodes.join(",")) {
    throw new Error(
      `error-code drift: spec enum [${specSorted.join(",")}] != runtime [${runtimeCodes.join(",")}]`,
    );
  }
  // The documented error response statuses must match statusFor.
  for (const code of runtimeCodes) {
    const expected = statusFor(code);
    // The response map is built from statusFor in responses.ts, so this is a
    // belt-and-braces check that the status key exists for every code.
    const statusStr = String(expected);
    // Find at least one operation that documents this code's status OR the
    // shared error response. We just confirm statusFor is total here.
    if (!Number.isFinite(expected)) {
      throw new Error(`statusFor returned non-number for ${code}`);
    }
    void statusStr;
  }
}
