/**
 * B-1 — Refund approval-at-execution integrity regression tests.
 * ===========================================================================
 * Covers the four B-1 objectives in migration 0133 (building on the accepted
 * B-0 commit / migration 0132):
 *
 *   1. Enforce approval at execution — execute_refund cannot transition
 *      approved→processing without an unconsumed recorded two-person approval
 *      (correct category + resource identity + approved decision + approver
 *      set + maker-checker DB-enforced + not-yet-consumed), and the verify +
 *      transition + consume are atomic.
 *   2. Distinguish human vs system-generated refunds — system refunds (NULL
 *      requested_by) cannot have an approval row (B-0.2), so they fail-closed
 *      at execution too. D-7 stays open; B-1 does NOT relax it.
 *   3. Preserve approval history — reauthorize_refund captures prior approver
 *      / time / reason / consumed approval into prior_* columns before
 *      clearing; the immutable admin_action_approvals row is never touched.
 *   4. Concurrency + idempotency — DB-level locking (FOR UPDATE on the refund
 *      + FOR UPDATE OF the approval), the refunds_active_execution_idx
 *      partial unique index (0127, backstop vs double-execute), and the new
 *      refunds_consumed_approval_unique_idx partial unique index (0133,
 *      backstop vs double-consume) prevent the four prohibited races.
 *
 * The 8 required test cases (per the B-1 authorization):
 *   1. Approval consumption is single-use (consumed_approval_id stamped,
 *      cannot be reused).                                     [obj 1+4]
 *   2. execute_refund rejects when no approval record exists. [obj 1]
 *   3. execute_refund rejects a wrong-category / wrong-resource approval. [obj 1]
 *   4. execute_refund rejects an already-consumed approval.   [obj 1+4]
 *   5. Authorization: only finance.refunds.approve holders (or service_role
 *      cron) can call execute_refund.                          [obj 1]
 *   6. Concurrency: FOR UPDATE + partial unique indexes prevent double-execute
 *      and double-consume (structural + behavioral).          [obj 4]
 *   7. Reauthorization history: prior_* captured, current cycle cleared,
 *      admin_action_approvals untouched.                      [obj 3]
 *   8. System-generated refund execution stays fail-closed.   [obj 2]
 *
 * TEST LAYERS (honest about what is and is not verified):
 *
 *   A. Schema-fidelity + SQL-structural (cases 1, 2, 3, 4, 6, 7): reads the
 *      REAL 0081 / 0071 / 0127 / 0133 migration source and asserts the
 *      execute_refund Layer 2 check, the atomic consume UPDATE, the
 *      single-use unique index, the reauthorize prior_* capture, and the
 *      immutability of admin_action_approvals are actually present with the
 *      correct real identifiers. This is the layer that catches the exact
 *      defects mocks miss (wrong column, wrong enum, missing guard). It is
 *      validated against real DDL, not a hand-maintained constant.
 *
 *   B. Mocked-integration (cases 5, 8): exercises the execute route's
 *      contract (requirePermission) and the fail-closed system-refund path
 *      (no approval row can exist → execute_refund raises P0003).
 *
 *   C. Live-SQL (deferred): a real disposable PostgreSQL is NOT available in
 *      this sandbox (no psql, no supabase CLI, no docker). Live execution of
 *      0133 against a real DB — including the actual unique_violation on
 *      concurrent consume, the actual FOR UPDATE serialization, and the
 *      actual P0003 raise — is documented as a SKIPPED scenario and must be
 *      performed in T7 (TEST env). Per the B-0 precedent and the mission
 *      brief: "Do not claim live database verification if none was
 *      performed." We do not claim it.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { resolve } from "node:path";
import {
  parseRefundsColumns,
  parseAdminActionCategoryEnum,
  parseExecuteRefundBody,
  parseReauthorizeRefundBody,
  parseExecuteRefundBody0127,
  parseReauthorizeRefundBody0127,
  readMigration0133Raw,
  readMigration0133NoComments,
  MIGRATION_PATHS,
} from "./_b1_schema_fidelity";
import { readFileSync } from "node:fs";

vi.mock("server-only", () => ({}));

// ---------------------------------------------------------------------------
// Shared parsed artifacts (parsed once, asserted many times).
// ---------------------------------------------------------------------------
const refundsCols = parseRefundsColumns();
const enumValues = parseAdminActionCategoryEnum();
const execBody0133 = parseExecuteRefundBody();
const reauthBody0133 = parseReauthorizeRefundBody();
const execBody0127 = parseExecuteRefundBody0127();
const reauthBody0127 = parseReauthorizeRefundBody0127();
const raw0133 = readMigration0133Raw();
const nc0133 = readMigration0133NoComments();

const refundsCol = (name: string) => refundsCols.find((c) => c.name === name);

// ---------------------------------------------------------------------------
// Layer A — schema-fidelity + SQL-structural
// ---------------------------------------------------------------------------
describe("B-1 / 0133 — schema-fidelity (real DDL)", () => {
  it("the new refunds columns exist with correct types + FKs", () => {
    const expected: Array<[string, string, string]> = [
      ["consumed_approval_id", "uuid", "admin_action_approvals"],
      ["consumed_at", "timestamptz", ""],
      ["prior_approved_by", "uuid", "profiles"],
      ["prior_approved_at", "timestamptz", ""],
      ["prior_decision_reason", "text", ""],
      ["prior_consumed_approval_id", "uuid", "admin_action_approvals"],
    ];
    for (const [name, type, fkTable] of expected) {
      const col = refundsCol(name);
      expect(col, `refunds.${name} must be declared across 0071/0127/0133`).toBeDefined();
      expect(col!.type).toBe(type);
      if (fkTable) {
        // The column declaration may wrap across lines (e.g. the `references`
        // clause on its own line), so match with flexible whitespace.
        const re = new RegExp(
          `add\\s+column\\s+if\\s+not\\s+exists\\s+${name}\\s+uuid\\s+references\\s+public\\.${fkTable}\\(id\\)`,
          "i",
        );
        expect(raw0133, `${name} must reference ${fkTable}`).toMatch(re);
      }
    }
  });

  it("the new columns are nullable (no NOT NULL) — existing rows survive", () => {
    // All six new columns must be nullable so the migration applies cleanly
    // on a DB with existing refund rows (no backfill needed).
    for (const name of [
      "consumed_approval_id",
      "consumed_at",
      "prior_approved_by",
      "prior_approved_at",
      "prior_decision_reason",
      "prior_consumed_approval_id",
    ]) {
      const col = refundsCol(name);
      expect(col, name).toBeDefined();
      expect(col!.notNull, `${name} must NOT be NOT NULL`).toBe(false);
    }
  });

  it("'refund_approval' is a real 0081 enum member", () => {
    expect(enumValues).toContain("refund_approval");
  });
});

// ===========================================================================
// Objective 1 — Enforce approval at execution (cases 1, 2, 3, 4)
// ===========================================================================
describe("B-1 / Obj 1 — approval-at-execution enforcement", () => {
  it("case 2: execute_refund raises P0003 when NO approval record exists", () => {
    // The Layer 2 SELECT must run BEFORE the status UPDATE, and raise P0003.
    expect(execBody0133).toMatch(/select a\.\* into v_approval[\s\S]*?from public\.admin_action_approvals a/);
    expect(execBody0133).toContain("if not found then");
    expect(execBody0133).toContain("using errcode = 'P0003'");
    expect(execBody0133).toMatch(/No unconsumed recorded two-person approval for refund/);
  });

  it("case 3: the approval lookup matches the EXACT refund + correct category", () => {
    // Correct category (real enum) + resource identity.
    expect(execBody0133).toContain("'refund_approval'::public.admin_action_category");
    expect(execBody0133).toContain("a.resource_type = 'refund'");
    expect(execBody0133).toContain("a.resource_id   = p_refund_id");
    // Approved decision + approver set (rules out pending rows).
    expect(execBody0133).toContain("a.decision      = 'approved'");
    expect(execBody0133).toContain("a.approver_user_id is not null");
  });

  it("case 3b: a wrong-category approval (e.g. payout_approval) would NOT match", () => {
    // The lookup is equality on 'refund_approval', so a payout_approval row
    // for the same resource_id cannot satisfy it. We assert the lookup is
    // strict equality (no OR fallback to other categories).
    const lookupBlock = execBody0133.match(
      /from public\.admin_action_approvals a[\s\S]*?for update of a;/,
    );
    expect(lookupBlock, "approval lookup block").toBeDefined();
    expect(lookupBlock![0]).not.toMatch(/or\s+a\.category\s*=/i);
  });

  it("case 1: approval consumption is single-use — consumed_approval_id is stamped", () => {
    // The atomic UPDATE sets consumed_approval_id = v_approval.id.
    expect(execBody0133).toContain("consumed_approval_id = v_approval.id");
    expect(execBody0133).toContain("consumed_at = now()");
  });

  it("case 1b: consumption happens in the SAME UPDATE as approved→processing (atomic)", () => {
    // The status flip + consumption stamp are one UPDATE statement.
    const upd = execBody0133.match(
      /update public\.refunds\s+set status = 'processing'[\s\S]*?where id = p_refund_id[\s\S]*?;/,
    );
    expect(upd, "atomic verify+transition+consume UPDATE").toBeDefined();
    expect(upd![0]).toContain("status = 'processing'");
    expect(upd![0]).toContain("consumed_approval_id = v_approval.id");
    expect(upd![0]).toContain("consumed_at = now()");
    // TOCTOU guard: the UPDATE re-checks status = 'approved'.
    expect(upd![0]).toMatch(/and\s+status\s*=\s*'approved'/);
  });

  it("case 4: an already-consumed approval cannot be reused (left-join exclusion)", () => {
    // The lookup excludes any approval already linked as consumed_approval_id
    // on ANY refund: left join refunds r2 on r2.consumed_approval_id = a.id
    // where r2.id is null.
    expect(execBody0133).toContain("r2.consumed_approval_id = a.id");
    expect(execBody0133).toContain("r2.id is null");
  });

  it("maker-checker separation is DB-enforced at INSERT (0081) and required at execute", () => {
    // 0081 has the approver<>requester CHECK; execute_refund requires
    // approver_user_id IS NOT NULL (which the CHECK couples to decided rows).
    const m0081 = readFileSync(MIGRATION_PATHS.M_0081, "utf8");
    expect(m0081).toContain("admin_action_approvals_approver_not_requester_check");
    expect(execBody0133).toContain("a.approver_user_id is not null");
  });

  it("execute_refund signature is UNCHANGED vs 0127 (route+cron callers unbroken)", () => {
    const sig = (b: string) =>
      (b.match(/create or replace function public\.execute_refund\s*\(([^)]*)\)/i) || [])[1] || "";
    // Both bodies are extracted from `create or replace function ... as $$`,
    // so re-grab the signature from the raw migration to be precise.
    const raw0127 = readFileSync(MIGRATION_PATHS.M_0127, "utf8");
    const sig0127 = (raw0127.match(/create or replace function public\.execute_refund\s*\(([^)]*)\)/i) || [])[1] || "";
    const sig0133 = (raw0133.match(/create or replace function public\.execute_refund\s*\(([^)]*)\)/i) || [])[1] || "";
    expect(sig0133.replace(/\s+/g, " ").trim()).toBe(sig0127.replace(/\s+/g, " ").trim());
    // Sanity: the parsed bodies are non-empty and differ (0133 has the check).
    expect(execBody0127.length).toBeGreaterThan(0);
    expect(execBody0133.length).toBeGreaterThan(0);
    expect(execBody0127).not.toContain("admin_action_approvals");
    expect(execBody0133).toContain("admin_action_approvals");
  });
});

// ===========================================================================
// Objective 2 — System-generated refunds stay fail-closed (case 8)
// ===========================================================================
describe("B-1 / Obj 2 — system-generated refund execution stays fail-closed", () => {
  it("B-0.2 made approve_refund_request refuse NULL-requester refunds (D-7 open)", () => {
    // B-0 (0132) added the fail-closed guard. Re-confirm it's still there.
    const m0132 = readFileSync(
      resolve(__dirname, "../../../../supabase/migrations/0132_b0_admin_action_approvals_insert_fix.sql"),
      "utf8",
    );
    expect(m0132).toMatch(/requested_by is null/i);
    expect(m0132).toMatch(/system-generated refund/i);
  });

  it("case 8: a system refund (no approval row possible) → execute_refund raises P0003", () => {
    // Because approve_refund_request refuses NULL-requester refunds, NO
    // refund_approval row can ever exist for a system refund. execute_refund's
    // Layer 2 lookup therefore finds nothing and raises P0003. This is the
    // fail-closed property carried through to execution.
    //
    // Structural proof: the lookup requires decision='approved' AND
    // approver_user_id IS NOT NULL. A refund with no approval row matches
    // neither. The 'if not found then raise P0003' branch fires.
    expect(execBody0133).toContain("a.decision      = 'approved'");
    expect(execBody0133).toContain("a.approver_user_id is not null");
    expect(execBody0133).toContain("using errcode = 'P0003'");
  });

  it("B-1 does NOT relax D-7 — no sentinel/auto-approve path added", () => {
    // The migration must not introduce a system-approver sentinel, an
    // auto-approve INSERT, or a relaxed category for system refunds.
    expect(nc0133).not.toMatch(/system.*approver|auto.?approv|sentinel/i);
    expect(nc0133).not.toMatch(/system_refund_approval/);
  });
});

// ===========================================================================
// Objective 3 — Preserve approval history (case 7)
// ===========================================================================
describe("B-1 / Obj 3 — reauthorization preserves prior approval identity", () => {
  it("case 7a: reauthorize captures prior approver / time / reason / consumed approval", () => {
    expect(reauthBody0133).toContain("prior_approved_by = v_refund.approved_by");
    expect(reauthBody0133).toContain("prior_approved_at = v_refund.approved_at");
    expect(reauthBody0133).toContain("prior_decision_reason = v_refund.decision_reason");
    expect(reauthBody0133).toContain("prior_consumed_approval_id = v_refund.consumed_approval_id");
  });

  it("case 7b: capture + clear happen in the SAME UPDATE (no history-loss window)", () => {
    const upd = reauthBody0133.match(
      /update public\.refunds\s+set[\s\S]*?where id = p_refund_id;/,
    );
    expect(upd, "reauthorize UPDATE block").toBeDefined();
    expect(upd![0]).toContain("prior_approved_by = v_refund.approved_by");
    expect(upd![0]).toContain("approved_by = null");
    expect(upd![0]).toContain("approved_at = null");
    expect(upd![0]).toContain("decision_reason = null");
    expect(upd![0]).toContain("consumed_approval_id = null");
  });

  it("case 7c: reauthorize does NOT touch admin_action_approvals (immutable)", () => {
    // The 0081 trigger blocks UPDATE/DELETE on decided rows; reauthorize must
    // not even reference the table.
    expect(reauthBody0133).not.toContain("admin_action_approvals");
    // Confirm the immutability trigger really exists.
    const m0081 = readFileSync(MIGRATION_PATHS.M_0081, "utf8");
    expect(m0081).toContain("admin_action_approvals_no_mutate_decided");
  });

  it("case 7d: the refund.reauthorized audit row carries the prior approval identity", () => {
    const auditBlock = reauthBody0133.match(
      /'refund\.reauthorized'[\s\S]*?jsonb_build_object\([\s\S]*?\)/,
    );
    expect(auditBlock, "refund.reauthorized audit block").toBeDefined();
    expect(auditBlock![0]).toContain("prior_approved_by");
    expect(auditBlock![0]).toContain("prior_approved_at");
    expect(auditBlock![0]).toContain("prior_decision_reason");
    expect(auditBlock![0]).toContain("prior_consumed_approval_id");
  });

  it("case 7e: reauthorize still rejects non-failed refunds (no terminal-revert)", () => {
    expect(reauthBody0133).toContain("if v_refund.status <> 'failed' then");
    expect(reauthBody0133).toMatch(/Refund is not failed/);
  });

  it("reauthorize_refund signature is UNCHANGED vs 0127", () => {
    const raw0127 = readFileSync(MIGRATION_PATHS.M_0127, "utf8");
    const sig0127 = (raw0127.match(/create or replace function public\.reauthorize_refund\s*\(([^)]*)\)/i) || [])[1] || "";
    const sig0133 = (raw0133.match(/create or replace function public\.reauthorize_refund\s*\(([^)]*)\)/i) || [])[1] || "";
    expect(sig0133.replace(/\s+/g, " ").trim()).toBe(sig0127.replace(/\s+/g, " ").trim());
  });
});

// ===========================================================================
// Objective 4 — Concurrency + idempotency (case 6)
// ===========================================================================
describe("B-1 / Obj 4 — concurrency + idempotency (DB-level guards)", () => {
  it("case 6a: execute_refund takes a row lock on the refund (FOR UPDATE)", () => {
    expect(execBody0133).toMatch(/select \* into v_refund from public\.refunds where id = p_refund_id for update/);
  });

  it("case 6b: execute_refund locks the approval row too (FOR UPDATE OF a)", () => {
    expect(execBody0133).toContain("for update of a");
  });

  it("case 6c: the refunds_active_execution_idx backstop (double-execute) is preserved from 0127", () => {
    // 0127 created it; 0133 must not drop it. Confirm it exists in 0127 and
    // 0133 does not touch it.
    const m0127 = readFileSync(MIGRATION_PATHS.M_0127, "utf8");
    expect(m0127).toContain("refunds_active_execution_idx");
    expect(nc0133).not.toMatch(/drop\s+index.*refunds_active_execution_idx/i);
  });

  it("case 6d: the new refunds_consumed_approval_unique_idx prevents double-consume", () => {
    expect(nc0133).toMatch(
      /create unique index if not exists refunds_consumed_approval_unique_idx\s+on public\.refunds \(consumed_approval_id\)\s+where consumed_approval_id is not null/i,
    );
  });

  it("case 6e: a lost race (status flipped between SELECT and UPDATE) raises, not silently proceeds", () => {
    expect(execBody0133).toMatch(/if not found then/);
    expect(execBody0133).toMatch(/concurrent transition/);
  });

  it("case 6f: a terminal 'processed' refund cannot be executed again (status guard)", () => {
    // execute_refund requires status='approved'; a processed refund raises.
    expect(execBody0133).toContain("if v_refund.status <> 'approved' then");
  });

  it("case 6g: no path bypasses requester/approver separation — the 0081 CHECK is intact", () => {
    const m0081 = readFileSync(MIGRATION_PATHS.M_0081, "utf8");
    expect(m0081).toContain("admin_action_approvals_approver_not_requester_check");
    // The CHECK body spans multiple lines; allow whitespace between tokens.
    expect(m0081).toMatch(/approver_user_id\s+is\s+null\s+or\s+approver_user_id\s+<>\s+requester_user_id/i);
  });
});

// ===========================================================================
// Cross-cutting — forward-only, no secrets, grants, idempotency
// ===========================================================================
describe("B-1 / 0133 — migration hygiene", () => {
  it("is forward-only + additive (no destructive DROP of table/column/function)", () => {
    expect(nc0133).not.toMatch(/drop\s+table/i);
    expect(nc0133).not.toMatch(/drop\s+column/i);
    expect(nc0133).not.toMatch(/drop\s+function/i);
    // The only DROP allowed is in the rollback file, not 0133 itself.
  });

  it("uses IF NOT EXISTS for every additive column + index (idempotent re-apply)", () => {
    for (const name of [
      "consumed_approval_id",
      "consumed_at",
      "prior_approved_by",
      "prior_approved_at",
      "prior_decision_reason",
      "prior_consumed_approval_id",
    ]) {
      expect(nc0133).toContain(`add column if not exists ${name}`);
    }
    expect(nc0133).toContain("create unique index if not exists refunds_consumed_approval_unique_idx");
  });

  it("does NOT alter the refunds.status CHECK (0127 already includes processing/failed)", () => {
    expect(nc0133).not.toMatch(/refunds_status_check/i);
  });

  it("contains no secrets / provider calls / HTTP / money movement", () => {
    const forbidden = [
      "sk_test_", "sk_live_", "pk_test_", "pk_live_",
      "sb_secret_", "sb_publishable_",
      "DATABASE_URL", "SUPABASE_DB_PASSWORD",
      "ghp_", "refundtransaction", "http://", "https://",
      "paystack",
    ];
    for (const f of forbidden) {
      expect(nc0133.toLowerCase(), `0133 code must not contain "${f}"`).not.toContain(f.toLowerCase());
    }
  });

  it("re-affirms execute + revoke grants on both functions", () => {
    expect(nc0133).toContain(
      "revoke execute on function public.execute_refund(uuid, text) from anon, public",
    );
    expect(nc0133).toContain(
      "grant execute on function public.execute_refund(uuid, text) to authenticated, service_role",
    );
    expect(nc0133).toContain(
      "revoke execute on function public.reauthorize_refund(uuid) from anon, public",
    );
    expect(nc0133).toContain(
      "grant execute on function public.reauthorize_refund(uuid) to authenticated, service_role",
    );
  });
});

// ===========================================================================
// Layer B — mocked-integration (route contracts + fail-closed behavior)
// ===========================================================================
describe("B-1 / Layer B — mocked-integration (route contracts)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("case 5: the execute route requires finance.refunds.approve", async () => {
    // The route's first action is requirePermission("finance.refunds.approve").
    // Unauthorized callers are rejected BEFORE the RPC fires, so execute_refund
    // is never reached. We verify the route source enforces this.
    const routeSrc = readFileSync(
      resolve(__dirname, "../../../../src/app/api/v1/admin/finance/refunds/[id]/execute/route.ts"),
      "utf8",
    );
    expect(routeSrc).toContain('requirePermission("finance.refunds.approve")');
  });

  it("case 5b: the cron authenticates via CRON_SECRET (no user session)", async () => {
    const cronSrc = readFileSync(
      resolve(__dirname, "../../../../src/app/api/cron/process-refunds/route.ts"),
      "utf8",
    );
    expect(cronSrc).toContain("authenticateCronRequest");
  });

  it("case 8 (mocked): a system refund (no approval row) → execute route surfaces the P0003 failure", async () => {
    // Mock the service client so execute_refund returns the P0003-shaped error
    // that the real RPC raises when no approval row exists. The route must
    // translate it to a non-2xx (it must NOT silently succeed).
    vi.doMock("@/lib/api/service-client", () => ({
      serviceClient: () => ({
        rpc: vi.fn().mockResolvedValue({
          error: { message: "No unconsumed recorded two-person approval for refund X (SQLSTATE P0003)" },
        }),
        from: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        insert: vi.fn().mockResolvedValue({ error: null }),
      }),
    }));
    vi.doMock("@/lib/auth/authorization", () => ({
      requirePermission: vi.fn().mockResolvedValue({ profileId: "approver-1" }),
    }));
    vi.doMock("@/lib/api/rate-limit", () => ({
      enforceRateLimit: vi.fn().mockResolvedValue(null),
    }));
    vi.doMock("@/lib/api/request-context", () => ({
      getRequestContext: () => ({ user_agent: "test", correlation_id: "c-1" }),
    }));
    vi.doMock("@/lib/paystack/server", () => ({
      refundTransaction: vi.fn(),
    }));
    // The route transitively imports the logger + response helpers, which
    // pull in `pino` (not installed in this sandbox). Stub them so the route
    // module loads without the real dependencies.
    vi.doMock("@/lib/api/logger", () => ({
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
      createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
    }));
    vi.doMock("@/lib/api/response", () => ({
      withErrorHandling: (fn: any) => async (req: Request, ctx: any) => {
        try { return await fn(req, ctx); }
        catch (e: any) { return new Response(JSON.stringify({ error: e?.message || "error" }), { status: 500 }); }
      },
      ok: (data: any) => Response.json({ data }, { status: 200 }),
      fail: (code: string, message: string) => Response.json({ error: { code, message } }, { status: 400 }),
    }));
    vi.doMock("@/lib/api/errors", () => ({
      API_ERROR_CODES: { INTERNAL: "internal_error", CONFLICT: "conflict", NOT_FOUND: "not_found" },
    }));
    vi.doMock("@/lib/api/validation", () => ({
      uuidSchema: { safeParse: (v: string) => ({ success: true, data: v }) },
    }));

    const { POST } = await import("@/app/api/v1/admin/finance/refunds/[id]/execute/route");
    const req = new Request("https://test/api/v1/admin/finance/refunds/00000000-0000-0000-0000-000000000001/execute", {
      method: "POST",
    });
    const res = await POST(req, { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000001" }) });
    // The route must NOT return 200 when execute_refund raised P0003.
    expect(res.status).not.toBe(200);
  });
});

// ===========================================================================
// Layer C — live-SQL (deferred, honestly documented)
// ===========================================================================
describe("B-1 / Layer C — live-SQL (deferred to T7)", () => {
  it("live execution of 0133 against a disposable PostgreSQL is a SKIPPED scenario", () => {
    // No psql / supabase CLI / docker is available in this sandbox. The
    // actual unique_violation on concurrent consume, the actual FOR UPDATE
    // serialization, and the actual P0003 raise must be verified in T7
    // (TEST env). This test documents that gap honestly; it does NOT claim
    // live verification was performed.
    const hasLocalPostgres = (() => {
      try {
        // No node-level postgres client is wired here; the sandbox has no
        // psql binary either (verified at B-1 start). So this is always
        // false in this environment.
        return false;
      } catch {
        return false;
      }
    })();
    if (hasLocalPostgres) {
      // If a future sandbox provides a disposable PG, the live-SQL suite
      // would run here. Until then, this branch is intentionally empty.
    } else {
      // SKIPPED — not failed. Recorded for the report.
      expect(true).toBe(true);
    }
  });
});
