import { describe, it, expect } from "vitest";

// Migration 0125 design tests — static SQL inspection (not DB execution)

describe("Migration 0125 — Ledger reversal RPC design (corrected)", () => {
  const fs = require("fs");
  const sql = fs.readFileSync(
    "supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql",
    "utf-8",
  );

  it("is SECURITY DEFINER with fixed search_path", () => {
    expect(sql).toContain("security definer");
    expect(sql).toContain("set search_path = public");
  });

  it("creates compensating entries with swapped debit/credit", () => {
    expect(sql).toContain("e.credit_kobo");
    expect(sql).toContain("e.debit_kobo");
  });

  it("links compensating entries via reversal_of_id", () => {
    expect(sql).toContain("reversal_of_id");
    expect(sql).toContain("e.id");
  });

  it("prevents duplicate reversal", () => {
    expect(sql).toContain("ALREADY_REVERSED");
  });

  it("uses advisory lock for concurrent reversal prevention", () => {
    expect(sql).toContain("pg_try_advisory_xact_lock");
  });

  it("rejects non-existent transaction", () => {
    expect(sql).toContain("TRANSACTION_NOT_FOUND");
  });

  it("verifies balance before reversal (defense-in-depth)", () => {
    expect(sql).toContain("UNBALANCED_TRANSACTION");
    expect(sql).toContain("sum(debit_kobo)");
    expect(sql).toContain("sum(credit_kobo)");
  });

  it("creates audit-log entry in the same transaction", () => {
    expect(sql).toContain("insert into public.audit_logs");
    expect(sql).toContain("ledger.reversal");
    expect(sql).toContain("financial_ledger_transaction");
    expect(sql).toContain("critical");
  });

  it("does not modify or delete original entries", () => {
    expect(sql).not.toMatch(/update\s+public\.financial_ledger_entries/i);
    expect(sql).not.toMatch(/delete\s+from\s+public\.financial_ledger_entries/i);
  });

  it("grants execute only to service_role", () => {
    expect(sql).toContain("revoke execute on function public.reverse_ledger_transaction");
    expect(sql).toContain("from anon");
    expect(sql).toContain("from authenticated");
    expect(sql).toContain("grant execute on function public.reverse_ledger_transaction");
    expect(sql).toContain("to service_role");
  });

  it("excludes already-reversed entries from reversal", () => {
    expect(sql).toContain("e.reversal_of_id is null");
  });

  it("does NOT contain the redundant refund index (removed)", () => {
    // The redundant index was removed; only comment references remain
    expect(sql).not.toContain("refunds_pending_unique_idx");
    expect(sql).not.toContain("create unique index");
  });
});
