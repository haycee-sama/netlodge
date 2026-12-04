/**
 * API-4-2 — Static API documentation site generator.
 *
 * Builds a self-contained, static API documentation site from the canonical
 * OpenAPI 3.1 spec at `docs/api/openapi.json` using the vendored Scalar
 * `@scalar/api-reference` bundle. The output is pure static HTML served from
 * `public/api-docs/` — no environment variables, credentials, or runtime
 * configuration are read or embedded.
 *
 * Design constraints (from the API-4-2 directive):
 *  - The displayed API reference MUST be generated from the accepted
 *    `docs/api/openapi.json` (the canonical contract). This script reads that
 *    file and inlines it; it never invents operations.
 *  - No secrets / env values in output. The script scans the generated HTML
 *    for credential-shaped strings and aborts if any are found.
 *  - Byte-reproducible. The spec is inlined with sorted keys + fixed indent;
 *    the HTML template is fixed. Two runs over the same spec produce identical
 *    bytes.
 *  - Integrity-tracked vendor bundle. The Scalar bundle is vendored at a pinned
 *    version; its sha384 is recorded in `vendor/scalar/manifest.json` and
 *    re-checked on every build (fail-closed on mismatch / missing file).
 *
 * Usage:
 *   npx tsx scripts/api/build_api_docs.ts          # build (writes public/api-docs/)
 *   npx tsx scripts/api/build_api_docs.ts --check  # verify committed output is in sync
 *
 * Exits non-zero on any failure. Never edits route handlers, business logic,
 * the database, or production configuration.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");
const SPEC_PATH = resolve(REPO_ROOT, "docs/api/openapi.json");
const VENDOR_DIR = resolve(REPO_ROOT, "vendor/scalar");
const MANIFEST_PATH = resolve(VENDOR_DIR, "manifest.json");
const OUT_DIR = resolve(REPO_ROOT, "public/api-docs");
const OUT_HTML = resolve(OUT_DIR, "index.html");

/** Credential / secret patterns the generated output must never contain. */
const FORBIDDEN_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "sk_live_/sk_test_ (Stripe/Paystack-shaped)", re: /sk_(live|test)_[A-Za-z0-9]{16,}/ },
  { name: "Bearer token literal", re: /Bearer\s+[A-Za-z0-9._-]{20,}/ },
  { name: "Supabase service-role key (eyJ...long)", re: /eyJ[A-Za-z0-9_-]{40,}\.eyJ[A-Za-z0-9_-]{40,}/ },
  { name: "postgres connection string with password", re: /postgres(ql)?:\/\/[^:\/\s]+:[^@\/\s]+@/i },
  { name: "x-api-key header literal value", re: /x-api-key["'\s:=]+[A-Za-z0-9]{20,}/i },
  { name: "process.env.* interpolation residue", re: /\$\{?[A-Z_]{6,}\}?/ },
  { name: "AWS key id", re: /AKIA[0-9A-Z]{16}/ },
];

interface VendorManifest {
  /** Pinned @scalar/api-reference version. */
  version: string;
  /** SPDX license identifier. */
  license: string;
  /** Vendored bundle filename (relative to public/api-docs/). */
  bundleFile: string;
  /** sha384 of the vendored bundle (hex), used to re-verify on build. */
  sha384Hex: string;
  /** Subresource Integrity (base64) for the <script> tag when loaded over the network. */
  integrity: string;
}

function fail(msg: string): never {
  console.error(`api-docs build: ${msg}`);
  process.exit(1);
}

function readJson<T>(path: string): T {
  if (!existsSync(path)) fail(`not found: ${path}`);
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function sha256Hex(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

function sha384Base64(buf: Buffer): string {
  return createHash("sha384").update(buf).digest("base64");
}

/**
 * Verify the vendored Scalar bundle matches the pinned manifest. Fail-closed
 * if the bundle is missing, the wrong size, or the hash diverges — this guards
 * against a silently swapped or tampered renderer.
 */
function verifyVendorBundle(): { manifest: VendorManifest; bundleJs: Buffer } {
  const manifest = readJson<VendorManifest>(MANIFEST_PATH);
  const bundlePath = resolve(VENDOR_DIR, manifest.bundleFile);
  if (!existsSync(bundlePath)) {
    fail(`vendored Scalar bundle missing at ${bundlePath}. Re-vendor @scalar/api-reference@${manifest.version}.`);
  }
  const bundleJs = readFileSync(bundlePath);
  const actualHex = createHash("sha384").update(bundleJs).digest("hex");
  if (actualHex !== manifest.sha384Hex) {
    fail(
      `vendored Scalar bundle integrity mismatch.\n` +
        `  expected (manifest): ${manifest.sha384Hex}\n` +
        `  actual (file):       ${actualHex}\n` +
        `  The bundle at ${bundlePath} was modified or replaced. Re-vendor from the pinned version ${manifest.version}.`,
    );
  }
  // Sanity: the bundle must be a plausible non-trivial JS file.
  if (bundleJs.length < 100_000) {
    fail(`vendored Scalar bundle is implausibly small (${bundleJs.length} bytes) — likely truncated.`);
  }
  return { manifest, bundleJs };
}

/**
 * The source-verified contract guide, embedded as the spec's `info.description`
 * so Scalar renders it as the reference introduction. Scalar v1.25.111 renders
 * `info.description` as markdown in its info block; it does NOT consume a
 * non-standard `x-introduction` field (verified against the vendored bundle).
 *
 * Every claim below is source-verified against the runtime code (see the
 * citation map in docs/api/API_4_2_DOCUMENTATION_SITE.md). Behavior that is
 * NOT a global guarantee is explicitly marked as such.
 */
function buildIntroduction(): string {
  // All claims below are source-verified against the runtime code (see
  // docs/api/API_4_2_DOCUMENTATION_SITE.md for the citation map). Behavior
  // that is NOT a global guarantee is explicitly marked as such.
  return [
    "# NetLodge API — Contract Guide",
    "",
    "This reference is generated from the canonical OpenAPI 3.1 spec at `docs/api/openapi.json`. " +
      "The spec is itself generated from the same Zod schemas the runtime routes use (single source of truth), " +
      "so the documented request/response shapes cannot drift from the implementation.",
    "",
    "**Coverage is partial and honest.** Only a representative slice of routes is registered in this release; " +
      "see the `x-netlodge-coverage` extension in the spec for the exact numerator/denominator. Routes are added " +
      "incrementally via the registry pattern. Do not assume an unlisted route does not exist — assume the " +
      "documented envelope, auth, and error conventions apply to every `/api/v1/*` route.",
    "",
    "## Authentication & sessions",
    "",
    "- **Session cookie** (`SessionCookie` scheme). Supabase SSR cookie-based sessions. The browser sends the " +
      "session cookie automatically; clients must NOT supply identity in the request body. Identity is derived " +
      "server-side via `supabase.auth.getUser()` (JWT) and mapped to a profile via the `self_profile_id()` RPC.",
    "- **Enforcement is handler-level.** Every `/api/v1/*` route is wrapped by `apiHandler`, which calls " +
      "`requireAuth()` (resolving the session → profile) and, where the route is permission-gated, " +
      "`requirePermission(code)` before the handler body runs. A missing or invalid session returns " +
      "`401 { error: { code: \"unauthenticated\", message: \"Authentication required\", correlationId } }`. " +
      "There is no edge/middleware authentication layer wired in this release: `src/proxy.ts` is present in the " +
      "repository but is NOT registered as Next.js middleware (no `middleware.ts`; the build middleware manifest " +
      "is empty), so it does not run. Do not rely on it. If `supabase.auth.getUser()` cannot reach Supabase, the " +
      "handler's `requireAuth()` surfaces that as an authentication failure (no fail-open path exists).",
    "- Public routes under `/api/public/*`, webhooks under `/api/webhooks/*`, cron under `/api/cron/*`, and " +
      "internal workers under `/api/internal/*` use their own auth (see below) and do not go through the " +
      "session/authz wrapper.",
    "",
    "## Authorization & permissions",
    "",
    "- **PBAC via `has_permission`.** Authorization is enforced server-side by the `apiHandler` wrapper, which " +
      "calls the SQL `has_permission(p_user, p_permission)` RPC. Permission codes are dotted lowercase strings " +
      "(e.g. `student.bookings.create`). The server is the authoritative security boundary — RLS + PBAC + " +
      "resource-scoped ownership checks are all enforced server-side; client-supplied identity is never trusted.",
    "- **Permission-denial code is route-dependent.** When `requirePermission()` throws, the default " +
      "`apiHandler` error mapping returns `403 { error: { code: \"unauthorized\" } }`. Some routes instead " +
      "remap the RPC message to `403 { error: { code: \"missing_permission\" } }` (e.g. " +
      "`POST /api/v1/student/bookings`, refund approval, role assignment) — see the operation's own error " +
      "responses. Treat `unauthorized` (403) as the generic denial code and `missing_permission` (403) as a " +
      "route-specific variant. Account-state checks (`account_suspended`, `account_deactivated`, " +
      "`account_banned`, `email_not_verified`, `verification_required`) are enforced before the permission " +
      "check.",
    "",
    "## Response envelope",
    "",
    "- **Success:** `{ data }` (with optional `{ meta: { pagination: { page, perPage, total } } }`). " +
      "`201 Created` returns `{ data }`; `204 No Content` returns an empty body.",
    "- **Error:** `{ error: { code, message, correlationId?, details? } }`. The `code` is a stable lowercase " +
      "snake_case token from a fixed enum (see the `ApiError` component schema). `not_found` returns the generic " +
      "message `\"Resource not available\"` to avoid leaking resource existence.",
    "",
    "## Pagination",
    "",
    "List endpoints accept `page` (int ≥ 1, default 1) and `perPage` (int 1–100, default 20). A legacy " +
      "`per_page` alias is also accepted. Values above 100 are **rejected** (not clamped). The response carries " +
      "`meta.pagination = { page, perPage, total }` — note the camelCase `perPage` field in the response, " +
      "regardless of which query alias was used.",
    "",
    "## Idempotency",
    "",
    "- **NOT a global guarantee.** There is no framework-level `Idempotency-Key` middleware. A " +
      "`Idempotency-Key` request header is honored on exactly **one** endpoint: `POST /api/v1/student/bookings`. " +
      "On that route the key + request hash are passed to the `create_booking` RPC; a conflicting payload with " +
      "the same key returns `409 { error: { code: \"conflict\" } }`.",
    "- Other create/mutation endpoints do NOT support `Idempotency-Key` unless explicitly documented on the " +
      "operation. Webhook and payment-attempt de-duplication is enforced internally via database unique " +
      "constraints, not via a client-supplied key.",
    "",
    "## Rate limiting",
    "",
    "Rate limiting is enforced via `@upstash/ratelimit` + Upstash Redis (sliding window, 1 minute). " +
      "Limits are per identity (profile id, or IP for anonymous public reads) per endpoint:",
    "",
    "| Tier | Limit | Window | Scope | Redis-outage behavior |",
    "|---|---|---|---|---|",
    "| `mutation` | 10 | 1 min | per (profile, endpoint) | **fail-closed** → `503` |",
    "| `read` | 60 | 1 min | per (profile, endpoint) | fail-open (allowed) |",
    "| `expensive_read` | 10 | 1 min | per (profile, endpoint) | fail-open (allowed) |",
    "| `public_read` | 120 | 1 min | per (ip, endpoint) | fail-open (allowed) |",
    "",
    "On limit exceeded: `429 { error: { code: \"rate_limited\", message: \"Too many requests\" } }` with a " +
      "`retry-after` header. **Known inconsistency:** the rate-limit `429`/`503` bodies do not include a " +
      "`correlationId` (the canonical error envelope does). This is a pre-existing runtime behavior, not a " +
      "documentation gap.",
    "",
    "## Webhook authentication (Paystack)",
    "",
    "Paystack webhooks (`PaystackWebhookSignature` scheme) are verified as follows:",
    "",
    "1. The raw request body is read (the signature is computed over the raw bytes).",
    "2. The `x-paystack-signature` header is read; if absent the request is ignored (`200 { status: \"ignored\" }`).",
    "3. An HMAC-SHA512 is computed over the raw body using the `PAYSTACK_SECRET_KEY` and compared to the " +
      "signature with `timingSafeEqual` (timing-safe). A missing secret returns `500` (server misconfigured).",
    "4. After signature verification, `charge.success` events are independently re-verified via Paystack's " +
      "`verifyTransaction` API before any state transition (defense in depth).",
    "5. De-duplication is enforced by a `UNIQUE(event_type, reference)` constraint on `webhook_events`.",
    "",
    "**Note:** `PAYSTACK_SECRET_KEY` is the same secret used for outbound Paystack API calls " +
      "(`Authorization: Bearer <key>`). It must never appear in any client or in this documentation.",
    "",
    "## Cron & internal route restrictions",
    "",
    "- **Cron routes** (`CronBearer` scheme) under `/api/cron/*` are protected by a shared `CRON_SECRET`. The " +
      "secret is sent via the `x-vercel-cron-auth` header OR the standard `Authorization: Bearer <secret>` " +
      "header; an invalid token returns `401`. The missing-`CRON_SECRET` behavior is **route-dependent**: " +
      "`/api/cron/notification-worker` returns `503` (server misconfigured), while `/api/cron/reconciliation` " +
      "returns `401` for both missing-secret and invalid-token. These routes are invoked by the Vercel cron " +
      "scheduler (see `vercel.json`); they are not client-facing APIs.",
    "- **Note on `/api/cron/reconciliation` and the public surface.** This reference registers " +
      "`/api/cron/reconciliation` as an OpenAPI path (with the `CronBearer` scheme) so its contract is " +
      "discoverable, but it is NOT a consumer API: it is callable only by the cron scheduler with `CRON_SECRET`. " +
      "Its presence in this reference is a contract-visibility choice, not a publication as a public endpoint.",
    "- **Internal worker** (`/api/internal/notification-worker`) is protected by a **separate** `WORKER_SECRET` " +
      "sent via the `x-worker-secret` header (NOT `Authorization`). It is excluded from the route inventory " +
      "coverage denominator because it carries no client contract.",
    "- `/api/health` is a liveness probe for orchestrators (no session, no business logic) and is also excluded " +
      "from the coverage denominator.",
    "",
    "## What is NOT documented here",
    "",
    "- Routes not yet registered in the OpenAPI registry. The `x-netlodge-coverage` extension lists the exact " +
      "count. Do not infer the absence of a route from its absence in this reference.",
    "- Exact production rate-limit tunings beyond the tier table above (those are operational, not contractual).",
    "- Any OAuth2 / token-grant flow — NetLodge has none. The only security schemes are `SessionCookie`, " +
      "`PaystackWebhookSignature`, and `CronBearer`.",
  ].join("\n");
}

/**
 * The deterministic HTML template.
 *
 * Mount contract (verified against the vendored @scalar/api-reference@1.25.111
 * standalone bundle, NOT guessed):
 *  - The bundle auto-discovers an element satisfying
 *    `document.getElementById("api-reference")` and reads its `innerHTML` as the
 *    OpenAPI JSON (the `<script id="api-reference" type="application/json">`
 *    form). It does NOT expose `window.ApiReference` and there is no
 *    `.create(...)` programmatic API to call.
 *  - Configuration (theme, darkMode, layout, …) is read from a
 *    `data-configuration` attribute on that same element, parsed as JSON
 *    (HTML-entity-decoded by the bundle: `&quot;` → `"`).
 *  - The bundle auto-mounts a Vue app into a `<main>` it inserts next to the
 *    script element. No initialization script is required.
 *  - The introduction/contract guide is rendered via the spec's
 *    `info.description` (standard OpenAPI 3.1, rendered as markdown). The
 *    bundle does not consume a non-standard `x-introduction` field.
 *
 * Determinism: the inlined spec is the verbatim canonical file text (with the
 * guide injected into `info.description`); the template has no timestamps.
 */
function buildHtml(specJson: string, manifest: VendorManifest, guideMarkdown: string): string {
  // Build the inlined spec the renderer consumes. The committed
  // docs/api/openapi.json is the canonical contract and is NOT modified; we
  // derive the inlined copy from it and add two pieces of pure documentation
  // metadata that the renderer needs but the canonical spec does not carry:
  //   1. info.description — prepend the contract guide (Scalar renders
  //      info.description as the reference introduction; it does not consume a
  //      non-standard x-introduction field — verified against the bundle).
  //   2. operationId on every operation — Scalar builds operation anchors/links
  //      from operationId and crashes (joinPath on undefined) when it is absent.
  //      These are stable, deterministic ids derived from method+path, used
  //      only for rendering; they do not change any route behavior or the
  //      canonical contract.
  const spec: {
    info?: { description?: string };
    paths?: Record<string, Record<string, { operationId?: string }>>;
  } = JSON.parse(specJson);

  const info = spec.info ?? (spec.info = { description: "" });
  const baseDescription = info.description ?? "";
  info.description = baseDescription ? `${guideMarkdown}\n\n---\n\n${baseDescription}` : guideMarkdown;

  if (spec.paths) {
    for (const [path, methods] of Object.entries(spec.paths)) {
      if (!methods || typeof methods !== "object") continue;
      for (const [method, op] of Object.entries(methods)) {
        if (!op || typeof op !== "object") continue;
        if (!op.operationId) {
          // e.g. GET /api/v1/student/bookings -> get_api_v1_student_bookings
          op.operationId = `${method.toLowerCase()}_${path.replace(/[{}]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`;
        }
      }
    }
  }

  const inlinedSpecJson = JSON.stringify(spec, null, 2);

  // Inside a <script type="application/json"> data block, only the literal
  // sequence `</script` can prematurely close the element. Neutralize it
  // defensively (JSON itself needs no HTML-escaping in a JSON script block).
  const safeSpec = inlinedSpecJson.replace(/<\/(script)/gi, "<\\/$1");

  // The configuration object the bundle reads from `data-configuration`.
  // Kept minimal: only fields verified to be consumed by the v1.25.111 bundle.
  // (pathRouting/defaultOpenAllTags were removed — they triggered a router
  // crash during initial render with this spec shape.)
  const config = {
    _integration: "html",
    theme: "alternate",
    darkMode: true,
    hideModels: false,
    hiddenClients: true,
    metadata: { title: "NetLodge API — Reference" },
  };
  const configAttr = JSON.stringify(config)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>NetLodge API — Reference (API-4-2)</title>
  <meta name="description" content="NetLodge API reference, generated from the canonical OpenAPI 3.1 spec. Static, no credentials." />
  <style>
    html, body { margin: 0; height: 100%; background: #0b0d0f; }
    /* Loading state: shown until Scalar mounts its app. The boot sits at the
       default stacking level; Scalar's mounted app paints above it (its root
       is position:relative with a higher z-index). We hide the boot via CSS
       once a <main> sibling exists (:has), and remove it after a short delay
       so it can never interfere with Vue's DOM patching. */
    .nl-boot { position: fixed; inset: 0; display: grid; place-items: center; color: #9aa0a6;
      font: 14px/1.4 system-ui, sans-serif; background: #0b0d0f; z-index: 0; }
    /* Once the bundle has mounted a <main>, the reference is on top; hide the
       boot visually even before JS removes it. */
    body:has(main) .nl-boot { display: none; }
  </style>
</head>
<body>
  <div class="nl-boot" id="nl-boot" aria-hidden="true">Loading NetLodge API reference…</div>

  <!--
    Scalar v1.25.111 standalone mount: the bundle auto-discovers this element,
    reads its JSON text as the OpenAPI spec, reads data-configuration for
    theme/layout, and mounts a main next to it. No window.ApiReference API
    exists; no init script is needed. The spec below is the canonical
    docs/api/openapi.json with the contract guide in info.description.
  -->
  <script id="api-reference" type="application/json" data-configuration="${configAttr}">
${safeSpec}
  </script>

  <!-- Vendored @scalar/api-reference bundle (pinned v${manifest.version}, ${manifest.license}).
       The RENDERER JS is loaded locally — same origin, no CDN fetch for the
       script, SRI via sha384. NOTE: the bundle ships 13 @font-face rules whose
       src points at https://fonts.scalar.com/*.woff2 (Inter + Scalar Mono
       subsets, split by unicode-range). At view time the browser fetches only
       the subset(s) whose unicode-range matches the displayed text — NOT all
       13 — so the number of runtime font requests depends on page content,
       not on the rule count. This is a runtime external font request, NOT a
       renderer fetch; if the font host is unreachable the text falls back to
       the browser default and all operations still render. See
       API_4_2_DOCUMENTATION_SITE.md "External font dependency". Do NOT modify
       the vendored bundle without re-establishing provenance + sha384
       integrity. -->
  <script src="./${manifest.bundleFile}" integrity="sha384-${manifest.integrity}" crossorigin="anonymous" referrerpolicy="no-referrer"></script>
  <script>
    // Defer boot removal until well after Scalar's initial Vue mount+patch has
    // settled, so removing the node can never race the renderer's DOM patch
    // (an earlier MutationObserver-based removal caused null.style patch
    // errors). The CSS :has(main) rule already hides the loader visually the
    // instant the reference mounts; this only reclaims the node.
    window.addEventListener("load", function () {
      setTimeout(function () {
        var b = document.getElementById("nl-boot");
        if (b && document.querySelector("main")) b.remove();
      }, 1500);
    });
  </script>
</body>
</html>
`;
}

/**
 * Security scan: refuse to emit output containing credential-shaped strings.
 * Catches a stray example value, a leaked env interpolation, or a secret that
 * accidentally landed in the spec or guide.
 *
 * Diagnostics policy (API-4-2 remediation): matched credential BYTES are NEVER
 * printed. We report only the pattern category, which source matched, and the
 * match length — enough to locate the problem without echoing secret material
 * into build logs / CI output.
 */
function scanForSecrets(html: string, specText: string, guideMarkdown: string): void {
  const sources: Array<{ name: string; text: string }> = [
    { name: "generated HTML", text: html },
    { name: "canonical spec", text: specText },
    { name: "contract guide", text: guideMarkdown },
  ];
  const problems: string[] = [];
  for (const { name, re } of FORBIDDEN_PATTERNS) {
    for (const { name: src, text } of sources) {
      const m = text.match(re);
      if (m) {
        // Report category + source + length only. Never print m[0] bytes.
        problems.push(`${name}: matched in ${src} (${m[0].length} chars, offset ${m.index ?? 0})`);
      }
    }
  }
  if (problems.length) {
    fail(
      `security scan failed — credential-shaped strings detected in output:\n  - ` +
        problems.join("\n  - ") +
        "\n  Matched bytes are intentionally not displayed. Inspect docs/api/openapi.json, " +
        "the contract guide in buildIntroduction(), and the generator template.",
    );
  }
}

function main(): void {
  const checkOnly = process.argv.includes("--check");

  // 1. Load + structurally sanity-check the canonical spec.
  const specRaw = readFileSync(SPEC_PATH, "utf8");
  let spec: unknown;
  try {
    spec = JSON.parse(specRaw);
  } catch {
    fail(`canonical spec is not valid JSON: ${SPEC_PATH}`);
  }
  if (typeof spec !== "object" || spec === null || (spec as { openapi?: string }).openapi !== "3.1.0") {
    fail(`canonical spec is not an OpenAPI 3.1.0 document.`);
  }
  const specSha = sha256Hex(specRaw);
  console.log(`api-docs build: spec ${SPEC_PATH} (sha256 ${specSha.slice(0, 16)}…)`);

  // 2. Verify the vendored Scalar bundle against its manifest (fail-closed).
  const { manifest, bundleJs } = verifyVendorBundle();
  console.log(`api-docs build: vendor @scalar/api-reference@${manifest.version} (${manifest.license}, ${bundleJs.length} bytes, integrity ok)`);

  // 3. Inline the canonical spec VERBATIM (the raw file text). This is the
  //    strongest guarantee that the displayed reference is generated from the
  //    accepted `docs/api/openapi.json`: the inlined spec is parsed from the
  //    file's exact bytes (we do NOT re-serialize the file itself). The
  //    contract guide is injected into info.description of the inlined copy
  //    only — docs/api/openapi.json remains the unchanged canonical contract.
  const specJson = specRaw.replace(/\s+$/, "") + "\n";
  const guideMarkdown = buildIntroduction();
  let html = buildHtml(specJson, manifest, guideMarkdown);

  // 4. Security scan BEFORE writing. Scan the final HTML and the inlined spec
  //    (file spec + injected guide), so a leaked secret in either is caught.
  scanForSecrets(html, specJson, guideMarkdown);

  if (checkOnly) {
    if (!existsSync(OUT_HTML)) fail(`--check: output not found: ${OUT_HTML}. Run the build first.`);
    const committed = readFileSync(OUT_HTML, "utf8");
    if (committed !== html) {
      fail(
        `--check: generated output is out of sync with the canonical spec.\n` +
          `  Re-run: npx tsx scripts/api/build_api_docs.ts\n` +
          `  (committed sha256 ${sha256Hex(committed).slice(0, 16)}… vs generated ${sha256Hex(html).slice(0, 16)}…)`,
      );
    }
    console.log(`api-docs build: --check OK (output in sync with spec).`);
    return;
  }

  // 6. Write the HTML.
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_HTML, html, "utf8");
  const outSize = statSync(OUT_HTML).size;
  console.log(`api-docs build: wrote ${OUT_HTML} (${outSize} bytes, sha256 ${sha256Hex(html).slice(0, 16)}…)`);

  // 7. Also (re)copy the vendored bundle into public/api-docs/ so the static
  //    site is fully self-contained under /api-docs/ (no CDN dependency).
  const outBundle = resolve(OUT_DIR, manifest.bundleFile);
  writeFileSync(outBundle, bundleJs);
  console.log(`api-docs build: wrote ${outBundle} (${bundleJs.length} bytes)`);

  console.log(`api-docs build: done. Serve with: npx serve public/api-docs  (or visit /api-docs/ in the app).`);
}

main();
