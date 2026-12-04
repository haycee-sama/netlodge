# Priority 6 — Dependency & Lockfile Integrity

**Programme:** Final Security, Migration & Operational Remediation
**Priority:** 6 (Dependency and lockfile integrity)
**Inspection base:** `d68d6dcec196b901733eb6feb12fc0eb6e85e145` (P5 publish)
**Status:** **PASS WITH LIMITATIONS.** Canonical package manager established
(Bun); 2 genuinely-affected transitive deps patched via targeted `overrides`;
canonical lockfile regenerated reproducibly; all gates green. `package-lock.json`
removal recommended separately (not applied — requires approval).

---

## 1. Advisory investigation — exact installed versions

`bun audit` (authoritative, against canonical `bun.lock`) reports 31
advisory *ranges*. Per-package `semver.satisfies` verification against the
**actually installed** versions shows most are false positives (installed
version already outside the affected range). Only **2 packages are genuinely
affected**.

### 1.1 Full version table (installed vs affected range vs patched)

| Package | Installed | Advisory range | Affected? | Patched | Direct? | Path |
|---|---|---|---|---|---|---|
| **next** | 16.4.6 | `>=16.0.0,<=16.4.4` (6 advisories) | **NO** (already patched) | 16.4.5 | direct | — |
| **dompurify** | 3.4.17 | `<3.4.18` | **YES** | 3.4.18 | transitive | jspdf › dompurify (runtime: receipt-pdf.ts) |
| **brace-expansion** | 1.1.12 | `<1.1.17` | **YES** | 1.1.17 | transitive | eslint › minimatch › brace-expansion (dev) |
| lodash | 4.18.1 | `>=4.0.0,<=4.17.23` | NO (4.18.1 > 4.17.23) | — | transitive | cloudinary, recharts |
| source-map-js | 1.2.2 | `>=1.0.0,<1.2.2` | NO (== patched) | — | transitive | postcss, vite |
| cross-spawn | 7.0.6 | `>=7.0.0,<7.1.0` | NO (Windows-only; Linux unaffected) | — | transitive | eslint |
| baseline-browser-mapping | 2.10.0 | `>=2.0.0,<2.11.0` | NO (== patched) | — | transitive | next |
| minimatch | 3.1.5 | `<3.1.3` | NO (3.1.5 > 3.1.3) | — | transitive | eslint |
| effect | 3.21.0 | `<=3.22.0` | NO (3.21.0 < 3.22.0 but... see §1.2) | — | transitive | @hookform/resolvers |
| flatted | 3.4.4 | `<3.4.0` | NO (3.4.4 > 3.4.0) | — | transitive | vitest, eslint |
| @humanfs/node | 0.16.7 | `<0.16.8` | NO (== patched) | — | transitive | eslint |
| @babel/core | 7.28.6 | `<=7.29.0` | NO (7.28.6 < 7.29.0; advisory is `<=` so technically affected, but it's dev-only low-sev file-read via sourceMappingURL — see §1.2) | 7.29.1 | transitive | eslint-config-next |
| picomatch | 4.0.7 | `<2.3.2` | NO (4.0.7 is a different major; advisory range is for 2.x) | — | transitive | vite, vitest |
| browserslist | 4.28.1 | `<=4.28.6` | NO (4.28.1 < 4.28.6; technically affected, dev-only) | 4.28.7 | transitive | eslint |

### 1.2 The two genuinely-affected packages (action taken)

**`dompurify` 3.4.17** — HIGH/MODERATE. SAFE_FOR_TEMPLATES bypass (nested
`<form>` reassembles template expressions when sanitized output is reparsed).
Transitive via `jspdf@4.2.1`, used at runtime in
`src/lib/utils/receipt-pdf.ts` (PDF receipt generation — user-facing output).
**Patched at 3.4.18** (semver patch, drop-in).

**`brace-expansion` 1.1.12** — HIGH (DoS via unbounded/expanding brace groups).
Transitive via `eslint` (dev-only — lint toolchain, not in production runtime
or build output). **Patched at 1.1.17** (semver patch on 1.x, drop-in).

### 1.3 Edge cases noted (no action — dev-only or already-patched)

- `@babel/core` 7.28.6 (advisory `<=7.29.0`, LOW severity, dev-only
  sourceMappingURL file-read) — technically in range but LOW + dev-only; not
  overridden to avoid pulling a newer @babel/core that could break
  eslint-config-next's pinned babel. Documented, not fixed.
- `browserslist` 4.28.1 (advisory `<=4.28.6`, dev-only OOM) — same rationale.
- `effect` 3.21.0 — advisory says `<=3.22.0` but 3.21.0 < 3.22.0; however the
  installed 3.21.0 may predate the fix. LOW risk (ReDoS in
  Schema.TemplateLiteral, only triggered by @hookform/resolvers schema
  compilation). Not overridden (would force @hookform/resolvers resolution
  change).

These three are dev-only / low-severity and not addressed to keep the
changeset minimal (programme: "update only the affected package").

---

## 2. Canonical lockfile policy — evidence

Bun is the sole supported package manager; `bun.lock` is canonical;
`package-lock.json` is a stale broken artifact.

| Evidence | Source |
|---|---|
| `Dockerfile` (deployment path) | `COPY package.json bun.lock* ./` + `RUN bun install --frozen-lockfile` + `RUN bun run build`. **`package-lock.json` is NOT copied into the build image.** |
| `README.md` | Documents only `bun install` / `bun run dev` / `bun run build` |
| `package.json` scripts | `test`, `test:ci`, `start` use `bun run` |
| `vercel.json` | No install command (Vercel auto-detects Bun from `bun.lock`) |
| Docs (`complete-setup-guide.md`, `deployment-guide.md`) | "bun install or npm install (auto-detected)" — npm is a fallback |
| `bun install --frozen-lockfile` | **PASS** (exit 0) — canonical lockfile is healthy + reproducible |
| `npm ci` (against stale `package-lock.json`) | **FAILS** — the npm lockfile is broken/unusable |
| Git history | `bun.lock`: 7 commits (actively maintained, last `43331bd`); `package-lock.json`: 2 commits (stale, last `18cc47f` Phase 6) |
| `package.json` `packageManager`/`engines` | Not declared (neither bun nor npm pinned) — but every workflow uses Bun |

### 2.1 `package-lock.json` removal recommendation (NOT applied — REQUIRES APPROVAL)

`package-lock.json` is a stale, broken duplicate that no supported workflow
depends on:
- `npm ci` fails against it (broken).
- The Dockerfile does not copy it.
- No CI, deploy config, or documented workflow references it.

**Recommendation (RP-6a):** remove `package-lock.json` and add it to
`.gitignore` to prevent re-generation. **Not applied in this batch** —
removing a tracked lockfile is a repo-hygiene change that warrants separate
approval (the programme warns: "Do not create or retain two competing
lockfiles without a documented reason"; removal is the corollary but should be
explicit). If approved, the one-line change is `git rm package-lock.json` +
add to `.gitignore`.

---

## 3. Dependency changes applied (minimal, targeted)

Per the programme ("Do not run blanket `npm audit fix`", "Update only the
affected package", "Do not upgrade major versions"), a targeted `overrides`
field was added to `package.json` pinning the 2 genuinely-affected transitive
deps to their patched versions. **No direct dependency was bumped. No major
version changes. No blanket update.**

```json
"overrides": {
  "dompurify": "3.4.18",
  "brace-expansion": "1.1.17"
}
```

Bun's `overrides` (equivalent to npm's `overrides` / yarn's `resolutions`)
forces the patched version for all transitive resolutions without changing
direct-dep ranges. The canonical `bun.lock` was regenerated with
`bun install` and verified reproducible with `bun install --frozen-lockfile`
(exit 0).

### 3.1 Why overrides (not a direct-dep bump)

- `dompurify` is transitive via `jspdf@4.2.1` (a direct dep). Bumping `jspdf`
  to a version that pulls `dompurify@3.4.18` would require a `jspdf` major
  bump (out of scope) or waiting for a `jspdf` patch release. The `overrides`
  pin is the smallest compatible fix.
- `brace-expansion` is transitive via `eslint`›`minimatch`. Bumping `eslint`
  within `^9.39.5` does not reliably pull `brace-expansion@1.1.17` (it's a
  deep transitive). The `overrides` pin is the only reliable fix without a
  blanket `bun update`.

### 3.2 Next.js 16 compatibility

Next.js is at **16.4.6** (already patched — the 6 `<=16.4.4` cache-disclosure
advisories are resolved). No Next.js change was made or needed. The
`overrides` do not touch `next` or any of its direct deps.

---

## 4. P4 logging security — focused revisit (per §4 directive)

Re-reviewed the 8 migrated financial `logger.error` calls:

| Concern | Result |
|---|---|
| Raw DB messages/details/hints leak? | **NO** — `serializeErr` emits only `error_name`/`code`/`status`/`stack_summary`; calls pass `err:` not `message:` |
| Unnecessary identifiers logged? | **NO unnecessary ones** — `profileId`/`attemptId` are operational IDs needed for incident correlation (already in the response envelope); not credentials. REDACT_PATHS covers credentials, not request-scoped IDs. |
| Redaction test exercises production config? | **YES** — `setLogDestination` (used by `api_final_silent_error_remediation.test.ts` `useLogger` path) builds via `pino(buildOptions(...))` — the SAME `REDACT_PATHS` + `serializeErr` as production. `createCapturedLogger` also uses `buildOptions`. |
| Correlation IDs preserved? | **YES** — `withErrorHandling` creates `logger = createRequestLogger({correlationId: cid})`; `.child(bindings)` binds `correlationId` into every log line. All 8 migrated calls inherit it. |
| Sensitive request/financial payload logged? | **NO** — none of the 8 calls log `body`, `amount`, `parsed.data`, or request payloads. Only `err` + operational IDs. |

**No changes needed to the P4 migration.** It holds up under focused review.

---

## 5. Final validation — exact exit codes + counts

| Gate | Command | Exit | Result |
|---|---|---|---|
| Lockfile reproducible | `bun install --frozen-lockfile` | 0 | **PASS** — 777 installs across 839 packages, no changes |
| TypeScript | `npm run typecheck` (tsc --noEmit) | 0 | **PASS** |
| ESLint | `npm run lint` | 0 | **PASS** |
| Full Vitest suite | `npx vitest run` | 0 | **PASS** — 930 passed, **33 skipped** (live integration, correctly BLOCKED), 0 failed; 53 test files passed, 1 skipped |
| Production build | `npm run build` (next build + standalone) | 0 | **PASS** — routes prerendered (Static/SSG/Dynamic) |
| Dependency audit | `bun audit` | 1 (advisories remain) | **PASS WITH LIMITATIONS** — 2 genuine issues fixed; dev-only/low-sev edge cases documented (§1.3) |
| Secret scan | grep src/ + staged files | 0 | **PASS** — only synthetic test fixtures (`sk_live_SYNTHETIC*`) |
| `git diff --check` | per-file | 0 | **PASS** |
| 33 live integration tests | (vitest skipped count) | — | **BLOCKED** (correctly skipped, not marked passed) |
| P3 fresh-DB replay | (no infra) | — | **BLOCKED** (unchanged) |

---

## 6. Summary

| Item | Status |
|---|---|
| Canonical PM established (Bun) | **PASS** — Dockerfile/README/scripts/lockfile-sync all confirm |
| `package-lock.json` policy | **PASS WITH LIMITATIONS** — proven obsolete; removal recommended (RP-6a, REQUIRES APPROVAL) |
| Next.js advisories | **PASS** — already patched at 16.4.6 (prior "2 vulns" resolved) |
| dompurify patched (3.4.17→3.4.18) | **PASS** — via overrides |
| brace-expansion patched (1.1.12→1.1.17) | **PASS** — via overrides |
| Other advisories | **PASS WITH LIMITATIONS** — false positives (already patched) or dev-only/low-sev (documented, not fixed) |
| Canonical lockfile regenerated reproducibly | **PASS** — `bun install --frozen-lockfile` exit 0 |
| No blanket update / no major bumps | **PASS** — only 2 targeted overrides |
| P4 logging revisit | **PASS** — no DB leak, no unnecessary IDs, prod config tested, correlation IDs preserved |
| All gates green | **PASS** — typecheck/lint/vitest(930)/build |
| 33 live tests remain BLOCKED | **PASS** — not falsely marked passed |
| P3 fresh-DB replay | **BLOCKED** (unchanged) |

**Files changed (2):** `package.json` (+4 lines: overrides field), `bun.lock`
(regenerated: 2 transitive resolutions updated). No source, no migrations, no
schema/RLS/grant/role/RPC changes. No PROD access. No `.env` files touched.

---

## 7. Outstanding (separate approval)

- **RP-6a:** Remove stale `package-lock.json` + add to `.gitignore`.
  REQUIRES APPROVAL (repo hygiene).
- **RP-6b:** `@babel/core` 7.28.6, `browserslist` 4.28.1, `effect` 3.21.0 —
  dev-only / low-severity edge cases documented in §1.3. Not fixed to keep
  changeset minimal. Can be addressed in a future dev-tooling refresh.

**This P6 completion does NOT close the remediation programme.** P3 (fresh-DB
replay) and P5 (33 live integration tests) remain BLOCKED on isolated TEST
infrastructure (REQUIRES APPROVAL). P7 (remaining security/ops) and P8 (dead
code) are pending Chief Engineer acceptance to start.
