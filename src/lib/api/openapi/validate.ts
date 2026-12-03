/**
 * OpenAPI 3.1 — formal document validation (Batch API-4-1).
 * ===========================================================================
 * Validates a generated OpenAPI 3.1 document against the OFFICIAL OpenAPI 3.1
 * meta-schema using `@hyperjump/json-schema`'s dedicated `openapi-3-1` entry
 * point. This is formal, full-document specification validation — NOT ordinary
 * JSON Schema validation of an instance against an arbitrary schema.
 *
 * WHY @hyperjump/json-schema
 * --------------------------
 * The API-4-1 acceptance audit rejected AJV v8 + the official OpenAPI 3.1
 * meta-schema: AJV 2020 produces mass false-positives (271 errors on a valid
 * spec) because it incompletely resolves `unevaluatedProperties` across the
 * meta-schema's `if/then/else` + `oneOf` constructs, and `strict:true` refuses
 * to compile the meta-schema at all. The Chief Engineer approved
 * `@hyperjump/json-schema` (MIT, 1.18.1) on the condition that its dedicated
 * OpenAPI 3.1 entry point be proven correct before commit. The compatibility
 * proof (6 probes) confirmed:
 *   - A minimal known-good OAS 3.1 doc → valid.
 *   - The generated NetLodge spec → valid.
 *   - Missing required field / invalid operation / invalid schema construct →
 *     invalid (caught for the right reasons).
 *   - Unresolved local `$ref` → structurally valid (the official meta-schema
 *     treats `$ref` as a URI-reference string; target resolution is a separate
 *     semantic step, already covered by the generator's dangling-`$ref` test).
 *
 * LOCAL + DETERMINISTIC
 * ---------------------
 * The official OpenAPI 3.1 meta-schema is PRE-LOADED in the `openapi-3-1`
 * entry point (verified via `hasSchema(...)`). Validation never fetches a
 * schema over the network — it is fully local and deterministic, safe for CI
 * and offline generation.
 *
 * SCOPE
 * -----
 * This module validates the document's STRUCTURE against the official
 * meta-schema. It does NOT resolve `$ref` targets (that is the generator
 * test's separate, complementary responsibility) and does NOT lint semantic
 * style. It catches: missing required fields, malformed operation/response/
 * parameter/schema objects, wrong types, and any construct the official
 * OpenAPI 3.1 meta-schema forbids.
 *
 * ERROR REPORTING
 * ---------------
 * Validation errors are returned as `{ instanceLocation, message }` pairs,
 * stripped of any instance values (so no request body, header, or secret can
 * leak into build logs). The assertion form throws with the same sanitised
 * summary.
 */
import { validate } from "@hyperjump/json-schema/openapi-3-1";
import type { Json } from "@hyperjump/json-pointer";
import type { OpenAPIObject } from "openapi3-ts/oas31";

/**
 * The official OpenAPI 3.1 meta-schema URI, pre-loaded by the `openapi-3-1`
 * entry point. `schema-base` is the document-level schema that pulls in the
 * full meta-schema (definitions + dialect).
 */
const OAS_3_1_SCHEMA_URI = "https://spec.openapis.org/oas/3.1/schema-base";

/** A single, sanitised validation finding (no instance values included). */
export interface OpenApiValidationFinding {
  /** JSON Pointer to the offending node in the document ("" = root). */
  instanceLocation: string;
  /** Human-readable description of the violation. */
  message: string;
}

/** The structured result of validating an OpenAPI 3.1 document. */
export interface OpenApiValidationResult {
  /** `true` iff the document satisfies the official OpenAPI 3.1 meta-schema. */
  valid: boolean;
  /** Sanitised findings (empty when `valid`). */
  findings: OpenApiValidationFinding[];
}

/**
 * Normalise a Hyperjump output node into a flat list of sanitised findings.
 * Hyperjump's `validate` returns an output tree (possibly with nested
 * `errors`). We walk it and collect every leaf error's location + message,
 * discarding the instance value itself so no document content leaks.
 */
function collectFindings(
  node: unknown,
  acc: OpenApiValidationFinding[],
): void {
  if (!node || typeof node !== "object") return;
  const n = node as {
    valid?: boolean;
    instanceLocation?: string;
    errors?: unknown[];
    errorsLocation?: string;
  };
  // Leaf error node: invalid + has no nested errors.
  if (n.valid === false && (!n.errors || n.errors.length === 0)) {
    acc.push({
      instanceLocation: n.instanceLocation ?? "",
      message: "OpenAPI 3.1 meta-schema violation",
    });
    return;
  }
  // Branch node: recurse into nested errors.
  if (Array.isArray(n.errors)) {
    for (const child of n.errors) collectFindings(child, acc);
  }
}

/**
 * Validate a complete OpenAPI 3.1 document against the official meta-schema.
 *
 * @returns a structured result. Never throws on an invalid document — callers
 *          decide whether to throw via {@link assertValidOpenApiDocument}.
 * @throws  only on a validator infrastructure failure (e.g. the meta-schema
 *          could not be loaded), which indicates a broken environment, not a
 *          bad document.
 */
export async function validateOpenApiDocument(
  doc: OpenAPIObject,
): Promise<OpenApiValidationResult> {
  let output: { valid: boolean; errors?: unknown[] };
  try {
    // `validate(url, value)` is the two-argument overload (the one-argument
    // form returns a curried validator). `value` is typed as Hyperjump's
    // `Json` union; `OpenAPIObject` is a plain JSON-serializable object at
    // runtime, so the cast through `unknown` is safe.
    output = (await validate(OAS_3_1_SCHEMA_URI, doc as unknown as Json)) as {
      valid: boolean;
      errors?: unknown[];
    };
  } catch (e) {
    // Infrastructure failure (meta-schema missing / corrupt). Surface it
    // loudly — this is never a "document is invalid" signal.
    throw new Error(
      `OpenAPI 3.1 validation infrastructure failure: ${(e as Error).message}. ` +
        `The @hyperjump/json-schema openapi-3-1 meta-schema should be pre-loaded; ` +
        `this indicates a broken installation.`,
    );
  }
  const findings: OpenApiValidationFinding[] = [];
  if (!output.valid) collectFindings(output, findings);
  return { valid: output.valid, findings };
}

/**
 * Validate and throw on failure. Returns the (valid) result on success.
 *
 * The thrown error lists up to 20 findings (capped to keep logs readable) as
 * `  - <instanceLocation>: <message>`. No instance values are included.
 */
export async function assertValidOpenApiDocument(
  doc: OpenAPIObject,
): Promise<OpenApiValidationResult> {
  const result = await validateOpenApiDocument(doc);
  if (!result.valid) {
    const shown = result.findings.slice(0, 20);
    const more =
      result.findings.length > 20
        ? `\n  ... and ${result.findings.length - 20} more`
        : "";
    const detail = shown
      .map((f) => `  - ${f.instanceLocation || "(root)"}: ${f.message}`)
      .join("\n");
    throw new Error(
      `OpenAPI 3.1 document FAILED formal validation against the official ` +
        `meta-schema (${result.findings.length} finding(s)):\n${detail}${more}`,
    );
  }
  return result;
}
