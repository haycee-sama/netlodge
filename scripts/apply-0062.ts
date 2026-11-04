/**
 * Apply migration 0062 — v2 with correct dollar-quote-aware splitter.
 */
import { Client } from "pg";
import dns from "dns";
import { readFileSync } from "fs";

dns.setDefaultResultOrder("ipv4first");

const CONN = process.env.DATABASE_URL;
if (!CONN) { console.error("DATABASE_URL required"); process.exit(1); }

const SQL_FILE = readFileSync("supabase/migrations/0062_phase2a_financial_remediation.sql", "utf8");

function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inDollarQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next2 = sql.substring(i, i + 2);

    // Handle line comments (-- to end of line)
    if (inLineComment) {
      if (ch === "\n") { inLineComment = false; }
      i++;
      continue;
    }
    if (!inDollarQuote && !inBlockComment && next2 === "--") {
      inLineComment = true;
      i += 2;
      continue;
    }

    // Handle block comments (/* ... */)
    if (inBlockComment) {
      if (next2 === "*/") { inBlockComment = false; i += 2; continue; }
      i++;
      continue;
    }
    if (!inDollarQuote && !inLineComment && next2 === "/*") {
      inBlockComment = true;
      i += 2;
      continue;
    }

    // Handle dollar quotes ($$ ... $$)
    if (next2 === "$$") {
      inDollarQuote = !inDollarQuote;
      current += "$$";
      i += 2;
      continue;
    }

    // Handle semicolon (statement terminator) — only outside dollar quotes and comments
    if (ch === ";" && !inDollarQuote && !inLineComment && !inBlockComment) {
      current += ";";
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = "";
      i++;
      continue;
    }

    current += ch;
    i++;
  }

  const trimmed = current.trim();
  if (trimmed.length > 0) {
    statements.push(trimmed);
  }

  return statements;
}

async function main() {
  const client = new Client({
    connectionString: CONN,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  });

  try {
    await client.connect();
    console.log("✅ Connected to TEST database\n");

    const statements = splitStatements(SQL_FILE);
    console.log(`Migration has ${statements.length} statements\n`);

    let success = 0;
    let failed = 0;
    const errors: string[] = [];

    for (let i = 0; i < statements.length; i++) {
      const stmt = statements[i];
      const preview = stmt.slice(0, 80).replace(/\n/g, " ");
      try {
        await client.query(stmt);
        console.log(`  [${i + 1}/${statements.length}] ✅ ${preview}...`);
        success++;
      } catch (err: any) {
        const msg = err.message;
        if (msg.includes("already exists") || msg.includes("duplicate_object")) {
          console.log(`  [${i + 1}/${statements.length}] ⏭️  (already exists) ${preview}...`);
          success++;
        } else {
          console.error(`  [${i + 1}/${statements.length}] ❌ ${preview}...`);
          console.error(`     Error: ${msg}`);
          errors.push(`Statement ${i + 1}: ${msg}`);
          failed++;
        }
      }
    }

    console.log(`\n=== Migration result: ${success} succeeded, ${failed} failed ===`);
    if (errors.length > 0) {
      console.log("\nErrors:");
      for (const e of errors) console.log(`  - ${e}`);
    }

    // Verification
    console.log("\n=== Verification ===");

    const { rows: payoutStatus } = await client.query(
      "select e.enumlabel from pg_enum e join pg_type t on e.enumtypid = t.oid where t.typname = 'payout_status' order by e.enumsortorder"
    );
    console.log("payout_status:", payoutStatus.map(r => r.enumlabel).join(", "));

    const { rows: ledgerTypes } = await client.query(
      "select e.enumlabel from pg_enum e join pg_type t on e.enumtypid = t.oid where t.typname = 'ledger_entry_type' order by e.enumsortorder"
    );
    console.log("ledger_entry_type:", ledgerTypes.map(r => r.enumlabel).join(", "));

    const { rows: paymentCols } = await client.query(
      "select column_name from information_schema.columns where table_schema='public' and table_name='payments' and column_name in ('estimated_fee_kobo','actual_fee_kobo','payment_method','fee_calc_version') order by column_name"
    );
    console.log("payments new columns:", paymentCols.map(r => r.column_name).join(", ") || "NONE");

    const { rows: payoutCols } = await client.query(
      "select column_name from information_schema.columns where table_schema='public' and table_name='payouts' and column_name in ('transfer_reference','transfer_initiated_at','transfer_code','transfer_failure_reason') order by column_name"
    );
    console.log("payouts new columns:", payoutCols.map(r => r.column_name).join(", ") || "NONE");

    const { rows: settings } = await client.query(
      "select key, value from platform_settings where key in ('agent_commission.rate','acquisition_fee.rate','service_fee.rate','booking.service_fee_rate') order by key"
    );
    console.log("Fee config keys:");
    for (const s of settings) console.log(`  ${s.key} = ${s.value}`);

    const { rows: rpcs } = await client.query(
      "select p.proname from pg_proc p join pg_namespace n on p.pronamespace = n.oid where n.nspname = 'public' and p.proname in ('mark_refund_completed_webhook','mark_payout_transfer_succeeded','mark_payout_transfer_failed','schedule_payout_for_payment','create_dispute','transition_dispute','process_chargeback','cancel_booking') order by p.proname"
    );
    console.log("RPCs present:", rpcs.map(r => r.proname).join(", "));

    // Check RPCs use record_audit
    for (const rpcName of ['schedule_payout_for_payment','create_dispute','transition_dispute','process_chargeback','cancel_booking']) {
      const { rows } = await client.query(
        "select prosrc from pg_proc p join pg_namespace n on p.pronamespace = n.oid where n.nspname='public' and p.proname=$1",
        [rpcName]
      );
      if (rows.length > 0) {
        const src = rows[0].prosrc;
        const usesRecordAudit = src.includes('record_audit');
        const hasTargetType = src.includes('target_type');
        console.log(`  ${rpcName}: ${usesRecordAudit ? '✅ record_audit' : '❌ no record_audit'} ${hasTargetType ? '⚠️ has target_type' : ''}`);
      }
    }

    // Check new webhook RPCs
    for (const rpcName of ['mark_refund_completed_webhook','mark_payout_transfer_succeeded','mark_payout_transfer_failed']) {
      const { rows } = await client.query(
        "select 1 from pg_proc p join pg_namespace n on p.pronamespace = n.oid where n.nspname='public' and p.proname=$1",
        [rpcName]
      );
      console.log(`  ${rpcName}: ${rows.length > 0 ? '✅ exists' : '❌ missing'}`);
    }

    // Check unique index
    const { rows: indexes } = await client.query(
      "select indexname from pg_indexes where schemaname='public' and tablename='payouts' and indexname='uq_payouts_one_active_per_booking'"
    );
    console.log("uq_payouts_one_active_per_booking:", indexes.length > 0 ? "✅ exists" : "❌ missing");

  } catch (err) {
    console.error("Fatal:", err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main();
