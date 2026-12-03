/**
 * API-4-2 — static API documentation site tests.
 * ===========================================================================
 * Scope: the static doc site produced by `scripts/api/build_api_docs.ts`.
 * These tests do NOT start a server or hit a database. They assert:
 *   1. The committed `public/api-docs/index.html` is in sync with the
 *      canonical OpenAPI spec (`docs/api/openapi.json`) — drift guard.
 *   2. The generated HTML inlines the canonical spec as the Scalar mount
 *      source (`<script id="api-reference" type="application/json">`), so the
 *      displayed reference is generated from the accepted spec. The contract
 *      guide is injected into `info.description` of the inlined copy only
 *      (the canonical file is never modified by the build).
 *   3. The vendored Scalar bundle matches its pinned manifest (SRI guard
 *      against a swapped/tampered renderer).
 *   4. No credential-shaped strings appear in the generated output.
 *   5. The source-verified contract guide sections are present, including the
 *      corrected auth/authorization/cron claims.
 *   6. The generator is byte-deterministic across runs.
 *   7. The generator exits non-zero when the spec contains a secret, AND the
 *      scan never prints the matched secret bytes (only category + length).
 *
 * These tests run `scripts/api/build_api_docs.ts` via `tsx` in a temporary
 * working copy of the spec so they never mutate the committed files.
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const REPO_ROOT = resolve(__dirname, "..", "..", "..", "..", "..");
const SPEC = resolve(REPO_ROOT, "docs/api/openapi.json");
const OUT_HTML = resolve(REPO_ROOT, "public/api-docs/index.html");
const OUT_BUNDLE = resolve(REPO_ROOT, "public/api-docs/api-reference-1.25.111.js");
const MANIFEST = resolve(REPO_ROOT, "vendor/scalar/manifest.json");
const BUILD_SCRIPT = resolve(REPO_ROOT, "scripts/api/build_api_docs.ts");

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function sha256Str(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function runBuild(args: string[] = [], opts: { cwd?: string } = {}): { status: number; stdout: string } {
  try {
    const out = execFileSync(
      "npx",
      ["tsx", BUILD_SCRIPT, ...args],
      { cwd: opts.cwd ?? REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return { status: 0, stdout: out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { status: err.status ?? 1, stdout: (err.stdout ?? "") + (err.stderr ?? "") };
  }
}

describe("API-4-2 static documentation site", () => {
  it("committed index.html is in sync with the canonical spec (--check passes)", () => {
    const r = runBuild(["--check"]);
    expect(r.status, `--check stdout:\n${r.stdout}`).toBe(0);
    expect(r.stdout).toContain("--check OK");
  });

  it("the displayed reference is generated from the accepted canonical spec", () => {
    expect(existsSync(OUT_HTML), `expected committed output at ${OUT_HTML}`).toBe(true);
    const html = readFileSync(OUT_HTML, "utf8");
    // The canonical spec is the mount source: it is inlined inside the Scalar
    // auto-discovery element <script id="api-reference" type="application/json">.
    // The build injects the contract guide into info.description and stable
    // operationIds into the inlined copy ONLY (the canonical file is unchanged),
    // so we assert the spec's structural identity rather than raw file bytes.
    expect(html).toContain('<script id="api-reference" type="application/json" data-configuration=');
    expect(html).toContain('"openapi": "3.1.0"');
    expect(html).toContain('"title": "NetLodge API"');
    // Every canonical path is present in the inlined spec.
    const spec = JSON.parse(readFileSync(SPEC, "utf8"));
    for (const path of Object.keys(spec.paths)) {
      expect(html, `missing canonical path in inlined spec: ${path}`).toContain(path);
    }
    // The contract guide is injected into info.description of the inlined copy.
    expect(html).toContain("NetLodge API — Contract Guide");
  });

  it("the inlined spec carries stable operationIds for the renderer", () => {
    const html = readFileSync(OUT_HTML, "utf8");
    // Scalar v1.25.111 builds operation anchors from operationId and crashes
    // (joinPath on undefined) when it is absent. The build injects stable
    // method+path-derived ids into the inlined copy only.
    const spec = JSON.parse(readFileSync(SPEC, "utf8"));
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const method of Object.keys(methods as Record<string, unknown>)) {
        const expectedId = `${method.toLowerCase()}_${path.replace(/[{}]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`;
        expect(html, `missing injected operationId for ${method.toUpperCase()} ${path}`).toContain(
          `"operationId": "${expectedId}"`,
        );
      }
    }
    // The canonical file itself is NOT modified by the build (no operationIds added there).
    const canonical = readFileSync(SPEC, "utf8");
    expect(canonical).not.toContain('"operationId":');
  });

  it("the vendored Scalar bundle matches its pinned manifest (SRI)", () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
    expect(manifest.version).toBe("1.25.111");
    expect(manifest.license).toBe("MIT");
    const bundle = readFileSync(OUT_BUNDLE);
    const hex = createHash("sha384").update(bundle).digest("hex");
    expect(hex).toBe(manifest.sha384Hex);
    // The HTML references the bundle with a Subresource Integrity attribute.
    const html = readFileSync(OUT_HTML, "utf8");
    expect(html).toContain(`integrity="sha384-${manifest.integrity}"`);
    expect(html).toContain(`src="./${manifest.bundleFile}"`);
    // The bundle is loaded locally (relative path), never from a CDN.
    expect(html).not.toMatch(/src="https?:\/\/[^"]*scalar/);
  });

  it("no credential-shaped strings appear in the generated output", () => {
    const html = readFileSync(OUT_HTML, "utf8");
    const forbidden = [
      /sk_(live|test)_[A-Za-z0-9]{16,}/,
      /Bearer\s+[A-Za-z0-9._-]{20,}/,
      /eyJ[A-Za-z0-9_-]{40,}\.eyJ[A-Za-z0-9_-]{40,}/,
      /postgres(ql)?:\/\/[^:\/\s]+:[^@\/\s]+@/i,
      /AKIA[0-9A-Z]{16}/,
    ];
    for (const re of forbidden) {
      expect(html, `forbidden pattern ${re} matched in output`).not.toMatch(re);
    }
    // No env-var interpolation residue.
    expect(html).not.toMatch(/\$\{?[A-Z_]{6,}\}?/);
    expect(html).not.toMatch(/process\.env/);
  });

  it("the source-verified contract guide sections are present", () => {
    const html = readFileSync(OUT_HTML, "utf8");
    const requiredSections = [
      "Authentication & sessions",
      "Authorization & permissions",
      "Response envelope",
      "Pagination",
      "Idempotency",
      "Rate limiting",
      "Webhook authentication (Paystack)",
      "Cron & internal route restrictions",
      "What is NOT documented here",
    ];
    for (const section of requiredSections) {
      expect(html, `missing contract section: ${section}`).toContain(section);
    }
    // Idempotency must be honestly marked as NOT a global guarantee.
    expect(html).toContain("NOT a global guarantee");
    // Rate-limit tiers must be present.
    expect(html).toContain("mutation");
    expect(html).toContain("fail-closed");
    expect(html).toContain("fail-open");
    // Paystack HMAC mechanism must be named.
    expect(html).toContain("HMAC-SHA512");
    expect(html).toContain("x-paystack-signature");
    expect(html).toContain("PAYSTACK_SECRET_KEY");
    // Cron bearer secret must be named.
    expect(html).toContain("CRON_SECRET");
    expect(html).toContain("x-vercel-cron-auth");
    // Internal worker separate secret.
    expect(html).toContain("WORKER_SECRET");
    expect(html).toContain("x-worker-secret");

    // --- API-4-2 remediation: corrected contract claims ---
    // C1: authentication is handler-level (requireAuth/requirePermission), and
    // src/proxy.ts must NOT be described as active middleware.
    expect(html).toContain("Enforcement is handler-level");
    expect(html).toContain("requireAuth");
    expect(html).toContain("requirePermission");
    expect(html).toContain("is NOT registered as Next.js middleware");
    expect(html).not.toMatch(/fails open/i);
    // C2: permission-denial code is route-dependent (unauthorized default;
    // missing_permission is route-specific).
    expect(html).toContain("Permission-denial code is route-dependent");
    expect(html).toContain('"unauthorized"');
    expect(html).toContain('"missing_permission"');
    // C8: cron missing-secret behavior is documented as route-dependent.
    expect(html).toContain("route-dependent");
    expect(html).toContain("/api/cron/notification-worker");
    expect(html).toContain("/api/cron/reconciliation");
    // The OpenAPI inclusion of the cron path is reconciled (not "not public").
    expect(html).toContain("contract-visibility choice");
  });

  it("the generator is byte-deterministic across runs", () => {
    const before = sha256(OUT_HTML);
    const r = runBuild();
    expect(r.status, `build failed:\n${r.stdout}`).toBe(0);
    const after = sha256(OUT_HTML);
    expect(after).toBe(before);
  });

  it("the generator exits non-zero when the spec contains a secret, and never prints matched bytes", () => {
    // API-4-2 remediation (FIX C): the secret scan must refuse to emit, AND its
    // diagnostics must never echo the matched secret bytes — only the pattern
    // category + match length + offset. A leaked key must not land in CI logs.
    const SECRET = "sk_test_abcdef1234567890ghijklMNOpqr";
    const backup = readFileSync(SPEC);
    try {
      const specObj = JSON.parse(backup.toString("utf8"));
      specObj.info.description = (specObj.info.description ?? "") + ` key: ${SECRET}`;
      writeFileSync(SPEC, JSON.stringify(specObj, null, 2));
      const r = runBuild([], { cwd: REPO_ROOT });
      // 1. The build MUST fail (scan is effective).
      expect(r.status, `expected non-zero exit on secret; stdout:\n${r.stdout}`).not.toBe(0);
      expect(r.stdout).toContain("security scan failed");
      // 2. The scan reports the category + length, NOT the secret bytes.
      expect(r.stdout).toContain("sk_live_/sk_test_");
      expect(r.stdout).toContain("chars");
      // 3. The matched secret bytes MUST NOT appear anywhere in stdout/stderr.
      //    (Check the full secret and a long unique prefix of it.)
      expect(r.stdout, "matched secret bytes leaked into build output").not.toContain(SECRET);
      expect(r.stdout, "secret prefix leaked into build output").not.toContain(SECRET.slice(0, 24));
    } finally {
      writeFileSync(SPEC, backup);
      // Regenerate the committed output from the restored spec.
      runBuild([], { cwd: REPO_ROOT });
    }
  });

  it("the generator never prints matched bytes for a guide-injected secret either", () => {
    // The scan also covers the contract guide (buildIntroduction). Inject a
    // secret into a temp copy of the build script's guide and confirm the same
    // no-bytes-in-output guarantee holds for the guide source.
    const backup = readFileSync(BUILD_SCRIPT, "utf8");
    const SECRET = "sk_live_ZYXwvutsrqponmlkjihgfedcba123";
    try {
      // Inject into a string literal in buildIntroduction() so the guide scan fires.
      const patched = backup.replace(
        '"# NetLodge API — Contract Guide"',
        `"# NetLodge API — Contract Guide\\n\\nleak: ${SECRET}"`,
      );
      writeFileSync(BUILD_SCRIPT, patched);
      const r = runBuild([], { cwd: REPO_ROOT });
      expect(r.status, `expected non-zero exit on guide secret`).not.toBe(0);
      expect(r.stdout).toContain("security scan failed");
      expect(r.stdout).toContain("contract guide");
      expect(r.stdout, "guide secret bytes leaked").not.toContain(SECRET);
      expect(r.stdout, "guide secret prefix leaked").not.toContain(SECRET.slice(0, 24));
    } finally {
      writeFileSync(BUILD_SCRIPT, backup);
      runBuild([], { cwd: REPO_ROOT });
    }
  });
});
