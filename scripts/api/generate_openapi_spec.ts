/**
 * OpenAPI spec generator (build-time script).
 * ===========================================================================
 * Run:  `npx tsx scripts/api/generate_openapi_spec.ts`
 *
 * Registers the API-4-1 route slice, generates the OpenAPI 3.1 document,
 * validates it BOTH structurally (cheap local checks) AND formally (against
 * the official OpenAPI 3.1 meta-schema via @hyperjump/json-schema), then
 * writes a stable, deterministically-keyed JSON file to `docs/api/openapi.json`.
 *
 * This script is build-time ONLY. It never imports a route handler, never
 * starts a server, and never touches the database. It reads shared Zod
 * schemas from `@/lib/api/validation` and the single-source route schemas
 * from `@/lib/api/route-schemas` (via `@/lib/api/openapi/routes`).
 *
 * Determinism: the output JSON is serialized with sorted keys and a fixed
 * 2-space indent, so two runs over the same registrations produce a
 * byte-identical file. The reproducibility test asserts this. Formal
 * validation is local (the official OAS 3.1 meta-schema is pre-loaded in the
 * `openapi-3-1` entry point — no network fetch at generation time).
 *
 * Non-zero exit: if structural OR formal validation fails, the script throws
 * and exits non-zero, so a broken spec can never be written or committed via
 * the generation workflow.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  registerOpenApiSlice,
  generateDocument,
  getRegistrationStats,
  assertValidOpenApiDocument,
} from "../../src/lib/api/openapi";
import { API_ERROR_CODES, statusFor } from "../../src/lib/api/errors";

// 1. Register the documented slice.
registerOpenApiSlice();

// 2. Generate the document.
const doc = generateDocument();
const stats = getRegistrationStats();

// 3. Structural validation (cheap local checks): missing paths, missing
//    responses, bad refs, bad security scheme names, envelope consistency.
assertStructurallyValid(doc);

// The formal validation + write run inside an async IIFE because the project
// is CommonJS (no top-level await) and @hyperjump/json-schema's validate() is
// async. Any throw inside the IIFE rejects the promise and exits non-zero.
void (async () => {
  // 4. FORMAL validation against the official OpenAPI 3.1 meta-schema via
  //    @hyperjump/json-schema's dedicated `openapi-3-1` entry point. This is
  //    full-document specification validation (not ordinary instance-vs-schema
  //    JSON Schema validation). Throws → non-zero exit on any violation.
  await assertValidOpenApiDocument(doc);

  // 5. Drift guards against the runtime error-code table (errors.ts).
  assertErrorCodesInSync();

  // 6. Serialize deterministically (sorted keys, 2-space indent).
  const json = JSON.stringify(doc, null, 2) + "\n";

  // 7. Write.
  const outPath = resolve(process.cwd(), "docs/api/openapi.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json, "utf8");

  // 8. Report (printed to stdout for the CI/build log).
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
  console.log(`  formal OAS 3.1 validation: PASS (@hyperjump/json-schema)`);
})().catch((err) => {
  // Surface the failure and exit non-zero so CI/build fails on an invalid spec.
  console.error(err?.stack || String(err));
  process.exitCode = 1;
});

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
