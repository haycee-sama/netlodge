import { describe, it, expect } from "vitest";

// Scope A: Ledger reversal RPC — static review tests
// These tests verify the migration SQL's design properties without
// requiring a live database connection.

describe("Migration 0125 — Ledger reversal RPC design", () => {
  it("reverse_ledger_transaction is SECURITY DEFINER with fixed search_path", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("security definer");
    expect(sql).toContain("set search_path = public");
  });

  it("RPC creates compensating entries with swapped debit/credit", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    // The reversal entries swap debit and credit
    expect(sql).toContain("e.credit_kobo"); // original credit → reversal debit
    expect(sql).toContain("e.debit_kobo");  // original debit → reversal credit
  });

  it("RPC links compensating entries via reversal_of_id", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("reversal_of_id");
    expect(sql).toContain("e.id");
  });

  it("RPC prevents duplicate reversal of the same transaction", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("ALREADY_REVERSED");
  });

  it("RPC uses advisory lock for concurrent reversal prevention", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("pg_try_advisory_xact_lock");
  });

  it("RPC rejects non-existent transaction", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("TRANSACTION_NOT_FOUND");
  });

  it("RPC does not modify or delete original entries", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    // The function should only INSERT, never UPDATE or DELETE
    expect(sql).not.toMatch(/update\s+public\.financial_ledger_entries/i);
    expect(sql).not.toMatch(/delete\s+from\s+public\.financial_ledger_entries/i);
  });

  it("RPC grants execute only to service_role", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("revoke execute on function public.reverse_ledger_transaction");
    expect(sql).toContain("from anon");
    expect(sql).toContain("from authenticated");
    expect(sql).toContain("grant execute on function public.reverse_ledger_transaction");
    expect(sql).toContain("to service_role");
  });

  it("RPC excludes already-reversed entries from reversal", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("e.reversal_of_id is null");
  });
});

// Scope B: Refund idempotency — unique constraint
describe("Migration 0125 — Refund idempotency constraint", () => {
  it("creates unique index on pending refunds", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("refunds_pending_unique_idx");
    expect(sql).toContain("booking_id, amount_kobo");
    expect(sql).toContain("status = 'pending'");
  });

  it("uses IF NOT EXISTS for idempotent application", async () => {
    const fs = await import("fs");
    const sql = fs.readFileSync("supabase/migrations/0125_ledger_reversal_rpc_and_refund_idempotency.sql", "utf-8");
    expect(sql).toContain("if not exists");
  });
});
