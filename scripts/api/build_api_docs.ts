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

/** The source-verified contract guide, embedded as Scalar's introduction. */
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
    "- The Next.js proxy (session-refresh middleware) refreshes the session on every `/api/v1/*` request and " +
      "returns a stable `401 { error: { code: \"unauthenticated\" } }` envelope when no session exists. It " +
      "**fails open** if Supabase is unreachable (the route handler then enforces auth).",
    "- Public routes under `/api/public/*`, webhooks under `/api/webhooks/*`, cron under `/api/cron/*`, and " +
      "internal workers under `/api/internal/*` are excluded from the session proxy and use their own auth " +
      "(see below).",
    "",
    "## Authorization & permissions",
    "",
    "- **PBAC via `has_permission`.** Authorization is enforced server-side by the `apiHandler` wrapper, which " +
      "calls the SQL `has_permission(p_user, p_permission)` RPC. Permission codes are dotted lowercase strings " +
      "(e.g. `student.bookings.create`). The server is the authoritative security boundary — RLS + PBAC + " +
      "resource-scoped ownership checks are all enforced server-side; client-supplied identity is never trusted.",
    "- A `403 { error: { code: \"missing_permission\" } }` is returned when the caller is authenticated but " +
      "lacks the required permission. Account-state checks (`account_suspended`, `account_deactivated`, " +
      "`account_banned`, `email_not_verified`, `verification_required`) are enforced before the permission check.",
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
      "header. A missing `CRON_SECRET` returns `503`; an invalid token returns `401`. These routes are invoked " +
      "by the Vercel cron scheduler (see `vercel.json`); they are NOT part of the public API surface.",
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

/** The deterministic HTML template. */
function buildHtml(specJson: string, manifest: VendorManifest): string {
  const intro = buildIntroduction();
  // The spec is embedded as a JSON text node inside a <script type="application/json">.
  // We escape ONLY the sequence that would close the script tag; JSON itself needs no
  // HTML-escaping inside a JSON script element, but we neutralize "</script" defensively.
  const safeSpec = specJson.replace(/<\/(script)/gi, "<\\/$1");
  const safeIntro = intro.replace(/<\/(script)/gi, "<\\/$1");
  const generatedAt = "generated-from-spec"; // no timestamp — keeps output byte-stable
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
    #api-reference { height: 100vh; }
    .nl-boot { position: fixed; inset: 0; display: grid; place-items: center; color: #9aa0a6;
      font: 14px/1.4 system-ui, sans-serif; background: #0b0d0f; z-index: 0; }
  </style>
</head>
<body>
  <div class="nl-boot" id="nl-boot">Loading NetLodge API reference…</div>
  <div id="api-reference" data-spec="${
    /* spec is loaded via the JSON script below, not an attribute, to avoid attr-escaping limits */
    ""
  }" data-${generatedAt}="docs/api/openapi.json"></div>

  <!-- Canonical OpenAPI 3.1 spec, inlined. This is the single source of truth. -->
  <script type="application/json" id="nl-openapi-spec">
${safeSpec}
  </script>

  <!-- Scalar configuration. Introduction content is source-verified contract guidance. -->
  <script type="application/json" id="nl-scalar-config">
{
  "spec": { "content": "__SPEC_PLACEHOLDER__" },
  "theme": "alternate",
  "darkMode": true,
  "layout": "modern",
  "hideModels": false,
  "hiddenClients": true,
  "defaultOpenAllTags": false,
  "pathRouting": { "enabled": false },
  "metadata": { "title": "NetLodge API — Reference" }
}
  </script>

  <!-- Vendored @scalar/api-reference bundle (pinned v${manifest.version}, ${manifest.license}). Loaded locally — no CDN, no network fetch at runtime. -->
  <script src="./${manifest.bundleFile}" integrity="sha384-${manifest.integrity}" crossorigin="anonymous" referrerpolicy="no-referrer"
    onerror="document.getElementById('nl-boot').textContent='Failed to load the API reference bundle. Run: npx tsx scripts/api/build_api_docs.ts'"></script>
  <script>
    // Hand the inlined spec + config to Scalar once the bundle has loaded.
    (function () {
      var specEl = document.getElementById('nl-openapi-spec');
      var cfgEl = document.getElementById('nl-scalar-config');
      function init() {
        try {
          var spec = JSON.parse(specEl.textContent);
          var cfg = JSON.parse(cfgEl.textContent.replace('"__SPEC_PLACEHOLDER__"', ''));
          cfg.spec = { content: spec };
          // Introduction is injected as the spec's x-introduction so Scalar renders it first.
          spec['x-introduction'] = ${JSON.stringify(safeIntro)};
          // Scalar's standalone build exposes window.ApiReference.
          var AR = window.ApiReference;
          if (AR && AR.create) { AR.create(document.getElementById('api-reference'), cfg); }
          var boot = document.getElementById('nl-boot'); if (boot) boot.remove();
        } catch (e) {
          var b = document.getElementById('nl-boot'); if (b) b.textContent = 'Failed to render API reference: ' + e.message;
        }
      }
      if (document.readyState === 'complete' || document.readyState === 'interactive') init();
      else document.addEventListener('DOMContentLoaded', init);
    })();
  </script>
</body>
</html>
`;
}

/**
 * Security scan: refuse to emit output containing credential-shaped strings.
 * Catches a stray example value, a leaked env interpolation, or a secret that
 * accidentally landed in the spec.
 */
function scanForSecrets(html: string, specText: string): void {
  const problems: string[] = [];
  for (const { name, re } of FORBIDDEN_PATTERNS) {
    for (const text of [html, specText]) {
      const m = text.match(re);
      if (m) problems.push(`${name}: matched "${m[0].slice(0, 40)}…"`);
    }
  }
  if (problems.length) {
    fail(
      `security scan failed — credential-shaped strings detected in output:\n  - ` +
        problems.join("\n  - ") +
        "\n  The API reference must never contain secrets. Inspect docs/api/openapi.json and the introduction copy.",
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
  //    accepted `docs/api/openapi.json`: the inlined bytes are byte-identical
  //    to the committed spec, so a hash of the inlined content == a hash of
  //    the file. We do NOT re-serialize, which would risk key-order drift.
  const specJson = specRaw.replace(/\s+$/, "") + "\n";
  let html = buildHtml(specJson, manifest);

  // 4. Security scan BEFORE writing.
  scanForSecrets(html, specJson);

  // 5. Ensure deterministic: replace the placeholder-free config line (the
  //    __SPEC_PLACEHOLDER__ is removed by the client script at runtime; we keep
  //    it only as a structural marker so the config JSON stays valid).
  //    (No post-processing needed — the template is already deterministic.)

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
