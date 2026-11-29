/**
 * GAP-F3 final read-only check: triggers/sequences/is_verified/seed-student
 * verification status. Same READ ONLY transaction guard. No RPC calls, no
 * writes.
 */
import pg from "pg";
import { readFileSync } from "node:fs";

const envText = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const DATABASE_URL = envText
  .split("\n")
  .find((l) => l.startsWith("DATABASE_URL="))
  ?.slice("DATABASE_URL=".length)
  ?.trim()
  ?.replace(/^["']|["']$/g, "");

const client = new pg.Client({
  connectionString: DATABASE_URL,
  connectionTimeoutMillis: 15000,
  query_timeout: 20000,
});
await client.connect();
await client.query("BEGIN READ ONLY");

const out = {};
const q = async (label, sql) => {
  try {
    await client.query("SAVEPOINT inspect");
    out[label] = (await client.query(sql)).rows;
    await client.query("RELEASE SAVEPOINT inspect");
  } catch (e) {
    out[label] = { __error: e.message };
    await client.query("ROLLBACK TO SAVEPOINT inspect").catch(() => {});
  }
};

// 1. Is the KYC trigger deployed on public.bookings?
await q(
  "booking_insert_triggers",
  `SELECT t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) AS definition
     FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'bookings' AND NOT t.tgisinternal
    ORDER BY t.tgname`
);

// 2. Does is_verified() exist + its argument signature?
await q(
  "is_verified_function",
  `SELECT p.proname,
          pg_get_function_identity_arguments(p.oid) AS args,
          pg_get_function_result(p.oid) AS result
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_verified'`
);

// 3. Does the booking_reference_seq sequence exist?
await q(
  "booking_reference_seq",
  `SELECT c.relname, c.relkind
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'booking_reference_seq'`
);

// 4. Constraints on public.bookings that could fire on INSERT (FK/check/excl).
await q(
  "booking_insert_constraints",
  `SELECT con.conname, con.contype,
          pg_get_constraintdef(con.oid) AS definition
     FROM pg_constraint con
     JOIN pg_class c ON c.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'bookings'
    ORDER BY con.contype, con.conname`
);

// 5. Is the seed student present, and is the student KYC-verified?
// (is_verified is the exact check the trigger performs.)
await q(
  "seed_student_verification",
  `SELECT p.id, p.email, p.account_status,
          public.is_verified(p.id, 'student') AS is_student_verified
     FROM public.profiles p
    WHERE p.email = 'seed_student_phase57@test.netlodge'
    LIMIT 1`
);

// 6. How many students exist at all, and how many are verified?
await q(
  "student_verification_summary",
  `SELECT count(*)::int AS total_students,
          count(*) FILTER (WHERE public.is_verified(p.id, 'student'))::int AS verified_students
     FROM public.profiles p
     JOIN public.user_roles ur ON ur.user_id = p.id
     JOIN public.roles r ON r.id = ur.role_id
    WHERE r.name = 'student'`
);

await client.query("ROLLBACK").catch(() => {});
await client.end().catch(() => {});
console.log(JSON.stringify(out, null, 2));
