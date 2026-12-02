# Agent Assignment Accept/Reject — Defect Analysis and Remediation Proposal

**Programme:** API-3 (post-Batch-3 focused investigation → final design gate)
**Scope:** Investigation and implementation **design** only. **No source-code, schema, RLS, migration, or database changes are authorized in this batch.**
**Author:** Engineering (automated)
**Date:** 2026-12-02 (investigation published `b8ab9df`; final design gate this revision)
**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `d06cd771b9c99e71ffa6534009c6059985730de6` (API-3 Batch 3)
**Status:** INVESTIGATION COMPLETE + **FINAL DESIGN GATE COMPLETE (Option B selected by Chief Engineer)**. The six §11 questions are resolved (§13). The final implementation design is in §14. **Awaiting Chief Engineer implementation authorization before any application/DB changes.**

---

## Executive summary

The agent assignment **accept** (`POST /api/v1/agent/assignments/[id]/accept`) and **reject** (`POST /api/v1/agent/assignments/[id]/reject`) routes report HTTP 200 success (`{ data: { accepted: true } }` / `{ data: { rejected: true } }`) while **the database row is never modified**. The assignment stays `pending`. The root cause was independently re-verified against the current source and the live TEST database (read-only); it is **not** the same as, and is narrower than, the historical "swallowed audit" diagnosis.

**Confirmed root cause (two compounding defects):**

1. **No agent-self UPDATE RLS policy.** `property_agent_assignments` has exactly one UPDATE policy, `assignments_update_landlord`, whose `USING` and `WITH CHECK` predicates both require `landlord_user_id = self_profile_id() AND owns_property(...)`. There is **no** policy permitting the assigned agent to UPDATE. When an agent calls accept/reject, the route's `.update(...)` runs under the authenticated (anon-key + cookie) client, which is fully RLS-bound. RLS silently filters the target row out of the UPDATE set, PostgREST returns **no error** (zero rows affected is not an error condition), and the route proceeds to return `ok(...)`. The landlord-side counterpart routes (`landlord/agents/[id]/approve` and `/revoke`) use the **identical** code pattern and **work**, because the landlord has an UPDATE policy — proving the asymmetry is solely the missing agent-self UPDATE policy.

2. **The audit-event RPC call always fails, and the failure is swallowed.** Both routes call `log_audit_event` with `p_action = "assignment.accepted"` / `"assignment.rejected"`. These values are **not members of the `audit_event_type` enum** (which has only `assignment.created`, `assignment.approved`, `assignment.revoked`). The RPC raises `invalid input value for enum audit_event_type`, but the routes `await` the RPC without checking its return, so the error is swallowed and **no audit row is ever written** — neither on a real transition (which never happens) nor on the no-op.

**Remediation recommendation (investigation phase):** a **narrow agent-self UPDATE RLS policy** (Option A), paired with a **mandatory app-layer affected-row-count check** and **enum/audit fixes**. This is the least-privilege option, is consistent with the working landlord-side pattern already in production, and avoids introducing a new SECURITY DEFINER RPC. A SECURITY DEFINER `accept_assignment`/`reject_assignment` RPC (Option B) is a valid alternative that additionally gives atomicity + audit in one call, but it is more code surface, a new privilege-escalation surface, and inconsistent with the landlord-side pattern that already works via RLS. See §6 for the full comparison and §7 for the (Option A) design sketch.

**Chief Engineer design decision (this revision): Option B — a narrowly scoped atomic database transition function.** The Chief Engineer reviewed the published investigation (`b8ab9df`), accepted the root-cause findings, and selected **Option B** as the preferred direction. The rationale (strict atomicity of state-transition + audit; DB-enforced identity + state machine; no broad agent UPDATE policy or service-role bypass as a shortcut) is accepted. The six unresolved questions in §11 are resolved in §13, and the final implementation design is in §14. The investigation-phase Option A design (§7) is retained for the record but is **superseded** by §14. RLS remains authoritative for ordinary data access; the new function enforces its own narrowly defined authorization because it executes with elevated privileges.

**Nothing is implemented in this batch.** This document is the final design. Implementation requires separate Chief Engineer authorization (DB migration + source changes + tests).

---

## 1. Objective and authorization

Chief Engineer accepted API-3 Batch 3's authorization inventory and authorized this **focused investigation** of the agent assignment accept/reject silent no-op. The directive mandates: investigation and implementation proposal only; no source-code, schema, RLS, migration, or database changes; verify the actual current source and TEST database state (read-only); do not assume the historical diagnosis is correct; compare a narrow RLS policy vs a SECURITY DEFINER RPC; recommend the least-privilege option; do not run accept/reject against real assignments; end with the approved documentation committed and pushed; do not merge into main.

---

## 2. Preflight

The starting state initially differed materially (local HEAD was 18 commits behind the expected `d06cd77`). After Chief Engineer authorization, three lossless recovery steps were applied: `git merge --ff-only origin/feature/api-programme-1a-1b-1c`, `git config --local core.fileMode false`, `chmod 600 .env.local`. The preflight was re-run and passed:

| Check | Result |
|---|---|
| Branch | `feature/api-programme-1a-1b-1c` ✓ |
| HEAD local | `d06cd771b9c99e71ffa6534009c6059985730de6` ✓ |
| Remote feature tip | `d06cd771b9c99e71ffa6534009c6059985730de6` (local == remote) ✓ |
| `main` / `origin/main` | both `4f0b87e46e3160cf091522e765dc5d666b6add00` — unchanged ✓ |
| Working-tree content | clean (0 staged, 0 unstaged content; 2 untracked local-only `gap_f3_*` probes, not staged) ✓ |
| `.env.local` | mode `0600`, gitignored ✓ |
| `core.fileMode` | `false` local-only, global unset ✓ |
| `gap_f3_*` scripts | 6 present, unchanged ✓ |

Preflight passed. No source/DB/RLS/migration/credential changes were made during recovery (the ff-merge only moved the local pointer forward to the already-pushed remote tip; no commits were created or discarded).

---

## 3. Method

Read-only investigation only:

1. Read the complete source of both routes, the assignment list/detail read routes, the landlord approve/revoke counterpart routes, the authorization helper module, and the typed Supabase client.
2. Traced the full migration history of `property_agent_assignments` RLS: `0005` (table), `0013c` (original 4 policies), `0023` (recreated SELECT/INSERT/DELETE, **not** UPDATE), `0084` (partial unique index), plus a repo-wide grep for any later UPDATE policy (none found).
3. Read the `log_audit_event` RPC definitions (`0019`, `0077`, `0114`) and the `audit_event_type` enum definition + every `alter type ... add value` across all migrations.
4. Ran a **read-only TEST database probe** (`scripts/batch4_assignment_defect_probe.mjs`, local-only, not staged) that opens a `BEGIN READ ONLY` transaction and selects from `pg_class`, `pg_policy`, `pg_enum`, `pg_proc`, `pg_indexes`, `information_schema.columns`. No writes, no RPC calls, no migrations applied.
5. Did **not** invoke accept/reject against any real assignment (per directive). Did not create, modify, or delete any business record.

---

## 4. Confirmed root cause (with evidence)

### 4.1 The accept route — `src/app/api/v1/agent/assignments/[id]/accept/route.ts`

The handler (45 lines) does, in order:

1. Parse + validate the `{id}` UUID (`uuidSchema`).
2. `requireAccountActive()` → resolves `profileId` from the authenticated session (never client-supplied). Account-active gate.
3. Rate-limit.
4. `createTypedClient()` — **the anon/publishable key + user cookies**, fully RLS-bound (confirmed in `src/lib/supabase/typed-server.ts`; uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, not the service key).
5. Fetch the assignment: `.select("id, agent_user_id, status").eq("id", parsed.data).maybeSingle()`. Under RLS, the `assignments_select_landlord_or_agent` policy (`agent_user_id = self_profile_id() OR landlord_user_id = ... OR admin`) makes the agent's own assignment **visible** — so this SELECT succeeds and the app-layer ownership + status checks (`agent_user_id !== profileId → 404`; `status !== "pending" → 409`) work correctly. **The authorization check is present and correct.**
6. The UPDATE:
   ```ts
   const { error } = await supabase
     .from("property_agent_assignments")
     .update({ status: "approved", approved_at: new Date().toISOString() })
     .eq("id", parsed.data)
     .eq("status", "pending");
   if (error) return fail("internal_error", "Could not accept assignment");
   ```
   - `if (error)` is the **only** failure check. **There is no affected-row count check.** The query does not pass `count: "exact"`, and even if it did, the count is not inspected.
   - Under RLS, the UPDATE is filtered by the only UPDATE policy, `assignments_update_landlord`, whose predicate is `landlord_user_id = self_profile_id() AND owns_property(self_profile_id(), property_id)`. The caller is the **agent**, not the landlord, so the predicate is false for every row, the UPDATE matches **zero rows**, and PostgREST returns `error: null` with no rows affected. Zero-rows-affected is **not** an error in the PostgREST/Supabase-js contract.
7. `log_audit_event` RPC call with `p_action: "assignment.accepted"` — see §4.3.
8. `return ok({ accepted: true })` → HTTP 200, `{ data: { accepted: true } }`.

**Net effect:** the route returns success; the row is unchanged (`pending`); no audit row is written.

### 4.2 The reject route — `src/app/api/v1/agent/assignments/[id]/reject/route.ts`

Structurally identical to accept (41 lines). Same fetch + ownership + status check, same `.update({ status: "rejected", updated_at: ... }).eq("id", ...).eq("status", "pending")`, same `if (error)`-only check, same unconditional `ok({ rejected: true })`, same `log_audit_event` with `"assignment.rejected"`. **Same root cause, same no-op, same false success.**

### 4.3 The audit-event defect (compounding)

Both routes call:
```ts
await supabase.rpc("log_audit_event", {
  p_action: "assignment.accepted",  // or "assignment.rejected"
  p_resource_type: "property_agent_assignment",
  p_resource_id: parsed.data,
  p_severity: "info",
});
```

Two independent failures, either of which is fatal:

1. **Enum membership.** The `log_audit_event` body (migration `0077`, the sole surviving overload after `0114` dropped the stale 6-arg form) begins with `v_event := p_action::public.audit_event_type;`. The `audit_event_type` enum contains, for assignments, only: `assignment.created`, `assignment.approved`, `assignment.revoked`. **`assignment.accepted` and `assignment.rejected` do not exist** (confirmed by repo-wide grep across all migrations AND by live TEST DB query of `pg_enum`). The cast raises `invalid input value for enum audit_event_type: "assignment.accepted"`.

2. **Authenticated-caller allowlist.** Even if the action were a valid enum value (e.g. `assignment.approved`), the RPC body restricts authenticated (non-service-role) callers to a 6-element `v_user_events` allowlist (`user.login`, `user.logout`, `user.profile_update`, `user.password_change`, `user.preferences_update`, `user.account_deletion_requested`). `assignment.*` events require `service_role`. The cookie-based typed client is an authenticated caller, so the RPC would raise `'authenticated callers may only log user-level audit events; assignment.approved requires service_role'`.

Because the routes `await` the RPC **without inspecting the return/error**, the raised exception is swallowed by the awaited-promise rejection (and ultimately by `withErrorHandling`, which only catches thrown errors, not unhandled rejections inside `await` expressions that don't throw to the outer scope — here the rejection becomes an unhandled rejection on the promise, not a thrown error in the handler's try/catch). **No audit row is written.** Notably, this means the defect does **not** produce a false audit trail (the historical worry); it produces **no** audit trail at all.

### 4.4 Why the historical "swallowed audit / PGRST203" diagnosis is not the cause here

Migration `0114` (GAP-F3 FINAL) already resolved the `log_audit_event` overload ambiguity (PGRST203) by dropping the stale 6-arg overload. Live TEST DB confirms exactly **1** `log_audit_event` overload remains. So the audit failure in these routes is **not** the PGRST203 ambiguity — it is the enum-membership + authenticated-caller-allowlist issue specific to the `assignment.accepted`/`assignment.rejected` action strings. The PGRST203 fix in `0114` did not and could not fix this, because these action strings were never valid enum values.

### 4.5 Live TEST database confirmation (read-only)

The probe (`scripts/batch4_assignment_defect_probe.mjs`, `BEGIN READ ONLY`) confirmed against the deployed TEST schema:

| Check | Result |
|---|---|
| RLS enabled on `property_agent_assignments` | `true` |
| RLS **forced** | `false` (service role bypasses; anon+cookie client is fully bound) |
| UPDATE policies | **1**: `assignments_update_landlord` — `using`/`with_check` = `landlord_user_id = self_profile_id() AND owns_property(...)` |
| Agent-self UPDATE policy | **absent** (confirmed: no UPDATE policy references `agent_user_id = self_profile_id()`) |
| `audit_event_type` values matching `assignment%` | `assignment.created`, `assignment.approved`, `assignment.revoked` only |
| `assignment.accepted` in enum | **no** |
| `assignment.rejected` in enum | **no** |
| `log_audit_event` overloads | **1** (8-arg form from `0077`) |
| `property_agent_assignments_one_active_per_agent_idx` | present (unique, on `(property_id, agent_user_id) WHERE status IN ('pending','approved')`) |
| `property_agent_assignments_one_approved_idx` | present (unique, on `(property_id, agent_user_id) WHERE status = 'approved'`) |

This reproduces the defect's preconditions in TEST without performing any accept/reject operation: the absence of the agent-self UPDATE policy is itself the proof. No business record was touched.

---

## 5. Current authorization model

### 5.1 Table — `public.property_agent_assignments`

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | uuid | NO | `uuid_generate_v4()` | PK |
| `property_id` | uuid | NO | — | FK → `properties(id)` ON DELETE CASCADE |
| `landlord_user_id` | uuid | NO | — | FK → `profiles(id)` ON DELETE CASCADE |
| `agent_user_id` | uuid | NO | — | FK → `profiles(id)` ON DELETE CASCADE |
| `scope` | `assignment_scope` enum | NO | `'listing_agent'` | `listing_agent`/`property_manager`/`full_authorized_manager` |
| `status` | `assignment_status` enum | NO | `'pending'` | `pending`/`approved`/`rejected`/`expired`/`revoked` |
| `approved_by` | uuid | YES | — | FK → `profiles(id)` ON DELETE SET NULL |
| `approved_at` | timestamptz | YES | — | |
| `starts_at` | date | NO | `CURRENT_DATE` | |
| `expires_at` | date | YES | — | |
| `revoked_at` | timestamptz | YES | — | |
| `revoked_by` | uuid | YES | — | FK → `profiles(id)` ON DELETE SET NULL |
| `rejection_reason` | text | YES | — | currently never populated (reject route doesn't set it) |
| `created_at` | timestamptz | NO | `now()` | |
| `updated_at` | timestamptz | NO | `now()` | maintained by `set_updated_at` trigger |

**Constraints / indexes / triggers:**
- `CHECK agent_user_id <> landlord_user_id` (no self-delegation) — migration `0005`.
- `property_agent_assignments_one_approved_idx` — UNIQUE `(property_id, agent_user_id) WHERE status = 'approved'` — migration `0005`.
- `property_agent_assignments_one_active_per_agent_idx` — UNIQUE `(property_id, agent_user_id) WHERE status IN ('pending','approved')` — migration `0084`.
- `set_updated_at` trigger (BEFORE UPDATE) — migration `0005`.

### 5.2 Current RLS policies (4, confirmed live)

| Policy | CMD | `USING` | `WITH CHECK` |
|---|---|---|---|
| `assignments_select_landlord_or_agent` | SELECT | `landlord_user_id = self_profile_id() OR agent_user_id = self_profile_id() OR has_permission(...,'admin.users.read_all')` | — |
| `assignments_insert_landlord` | INSERT | — | `landlord_user_id = self_profile_id() AND owns_property(self_profile_id(), property_id) AND has_permission(...,'landlord.agents.invite')` |
| `assignments_update_landlord` | UPDATE | `landlord_user_id = self_profile_id() AND owns_property(self_profile_id(), property_id)` | `landlord_user_id = self_profile_id() AND owns_property(self_profile_id(), property_id)` |
| `assignments_delete_admin` | DELETE | `has_permission(...,'admin.properties.manage_all')` | — |

**Key observations:**
- SELECT permits the assigned agent to **read** their own assignment (so the route's pre-check fetch succeeds).
- INSERT is landlord-only (landlord creates/invites).
- UPDATE is **landlord-only** — the assigned agent has no UPDATE path. **This is the defect.**
- DELETE is admin-only.
- RLS is enabled but **not forced** — `serviceClient()` (service role) bypasses RLS. The accept/reject routes correctly use the RLS-bound typed client (not service role), so they are bound by this gap. (The landlord list route at `landlord/agents` uses `serviceClient()` for a cross-tenant profile join, with a documented justification; that is a different, legitimate use.)

### 5.3 State-transition model (current, as enforced)

```
                 ┌──────────┐
   landlord INSERT → │ pending  │ ← initial state (default)
                 └────┬─────┘
                      │
        ┌─────────────┼─────────────┐
        │ (landlord)  │ (agent?)    │ (landlord)
        ▼             ▼             ▼
   ┌──────────┐  ┌──────────┐  ┌──────────┐
   │ approved │  │ rejected │  │ revoked  │
   └──────────┘  └──────────┘  └──────────┘
   (landlord        (agent       (landlord
    approve)         reject?)     revoke)
```

**Intended** transitions (per route existence + naming): landlord can approve/revoke (`landlord/agents/[id]/{approve,revoke}` — working); agent can accept/reject (`agent/assignments/[id]/{accept,reject}` — **broken**). "Accept" sets `status='approved'`; "reject" sets `status='rejected'`.

**Actual** transitions enforced by RLS: only the landlord can move a row out of `pending` (via the UPDATE policy). The agent's accept/reject routes are dead writes (0 rows).

### 5.4 Audit model (current)

- `audit_logs` is append-only (no UPDATE/DELETE policies; triggers block).
- `log_audit_event` is SECURITY DEFINER, 8-arg (migration `0077`), sole overload (post-`0114`).
- It validates `p_action::audit_event_type` (enum cast) and restricts authenticated callers to 6 user-level events; all other events require `service_role` with an explicit `p_actor_user_id`.
- Assignment-related enum values: `assignment.created`, `assignment.approved`, `assignment.revoked`. **No `assignment.accepted`/`assignment.rejected`.**
- The landlord approve/revoke routes **do not call `log_audit_event` at all** — they return `ok(...)` with no audit. (This is a separate, pre-existing audit gap on the landlord side, not the subject of this investigation, but noted for completeness.)

---

## 6. Remediation alternatives — comparison

### 6.1 Option A — Narrow agent-self UPDATE RLS policy + app-layer count check + audit/enum fixes

**Design:**

- **New policy** (migration, additive):
  ```sql
  create policy assignments_update_agent_self on public.property_agent_assignments
    for update to authenticated
    using (agent_user_id = public.self_profile_id())
    with check (agent_user_id = public.self_profile_id());
  ```
  This permits the assigned agent to UPDATE rows where they are the agent. The `WITH CHECK` prevents an agent from re-assigning a row to a different agent (`agent_user_id` cannot change to another user) — though the routes never change `agent_user_id`, the check is defense-in-depth.

- **Column restriction** (defense-in-depth): RLS policies cannot restrict *which columns* may be updated (Postgres column-level privileges can, via `GRANT UPDATE (status, approved_at, ...) ON property_agent_assignments TO authenticated`). This is optional; the app-layer route only sets `status`/`approved_at`/`updated_at`, and a hostile caller on the anon key cannot set `landlord_user_id`/`property_id` because the `WITH CHECK` re-asserts `agent_user_id = self` (and the landlord-only INSERT policy already governs those columns at insert time). Column-level GRANT is a hardening option, not a requirement.

- **App-layer affected-row check (mandatory, regardless of RLS):** both routes must request `count: "exact"` and treat 0 affected rows as a failure (409 conflict, since the pre-check already established the row was pending + owned — 0 rows means a concurrent transition won the race):
  ```ts
  const { error, count } = await supabase
    .from("property_agent_assignments")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .eq("id", parsed.data)
    .eq("status", "pending")
    .eq("agent_user_id", profileId);          // defense-in-depth
  if (error) return fail("internal_error", "Could not accept assignment");
  if (!count) return fail("conflict", "Assignment was no longer pending");
  ```
  The `.eq("agent_user_id", profileId)` is belt-and-braces (RLS already scopes it). The count check converts the silent no-op into an explicit failure — satisfying requirement #10 ("failure responses must not falsely report success") even if RLS were ever misconfigured.

- **Audit/enum fixes (mandatory):** add `assignment.accepted` and `assignment.rejected` to the `audit_event_type` enum (migration, additive `alter type ... add value`), **and** decide how the audit row is written:
  - **A1 (simpler):** keep the route-side `log_audit_event` RPC call, but add the two enum values. This still hits the authenticated-caller allowlist (`assignment.*` requires `service_role`). So the route must either (a) call `log_audit_event` via `serviceClient()` with an explicit `p_actor_user_id: profileId` (the pattern used by other service-side audit calls), or (b) the RPC's `v_user_events` allowlist must be extended to permit the authenticated agent to log these two events. Option (a) is cleaner and matches the existing service-side audit convention; the `serviceClient()` use is justified (audit is a trusted write, and the actor is server-derived `profileId`, not client-supplied).
  - **A2:** write the audit row via a direct INSERT in a small SECURITY DEFINER `log_assignment_decision` helper — but this approaches Option B.

**Pros:**
- **Least privilege.** The agent can UPDATE only rows where they are the agent, and only to states the app-layer route sets. No new privileged function.
- **Consistent with the working landlord pattern.** `landlord/agents/[id]/{approve,revoke}` already uses RLS + typed client + app-layer check and works. Option A makes the agent side symmetric.
- **Minimal new code surface.** One policy, one enum extension, a 2-line count check per route, a switch to `serviceClient()` for the audit call. No new RPC to review/secure.
- **RLS remains authoritative** (requirement #7). No service-role bypass for the state transition itself (requirement #8) — only for the audit write, which is the established convention.
- **Concurrency** is handled by the partial unique indexes + the count check: two concurrent accepts on the same pending row → one wins (count=1), the other gets count=0 → 409. Two concurrent accepts on *different* pending rows for the same (property, agent) are already blocked by `property_agent_assignments_one_active_per_agent_idx` (can't have two pending rows for the same pair).

**Cons:**
- The state-transition + audit are **not atomic** in a single DB call (two round-trips: UPDATE, then audit RPC). If the audit RPC fails after a successful UPDATE, the state has transitioned but no audit row exists. Mitigation: the audit call's failure is logged server-side (structured logging); the state transition itself is the source of truth. This is the **same** atomicity profile as the working landlord approve/revoke routes (which don't audit at all) and most existing RLS-based mutations in this codebase.
- RLS policies cannot enforce *which* status transitions are legal (e.g. can't prevent `pending → pending` or `approved → rejected` at the DB layer). The app-layer route's `.eq("status", "pending")` enforces the legal transition; the `WITH CHECK` only re-asserts ownership. A direct DB UPDATE bypassing the app could set an illegal transition — but only by the agent on their own row, which is low-impact (an agent setting their own assignment to `approved` without landlord approval is the very capability being granted). If stricter state-machine enforcement is wanted, that's Option B.

### 6.2 Option B — SECURITY DEFINER `accept_assignment` / `reject_assignment` RPC

**Design:** two SECURITY DEFINER PL/pgSQL functions, mirroring `approve_payout_request`/`reject_payout_request` (migration `0077`):

```sql
create or replace function public.accept_assignment(p_assignment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor  uuid := public.self_profile_id();
  v_row    public.property_agent_assignments;
begin
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  select * into v_row from public.property_agent_assignments
    where id = p_assignment_id for update;
  if not found then raise exception 'Assignment not found'; end if;
  if v_row.agent_user_id <> v_actor then raise exception 'Not your assignment'; end if;
  if v_row.status <> 'pending' then raise exception 'Assignment is not pending (status: %)', v_row.status; end if;

  update public.property_agent_assignments
    set status = 'approved', approved_at = now(), approved_by = v_actor, updated_at = now()
    where id = p_assignment_id;

  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('assignment.accepted', v_actor, 'property_agent_assignment', p_assignment_id, 'info',
          jsonb_build_object('status','approved','approved_by',v_actor));

  return p_assignment_id;
end;
$$;
grant execute on function public.accept_assignment(uuid) to authenticated;
revoke execute on function public.accept_assignment(uuid) from anon, public;
```
(plus `reject_assignment` analogously, and `alter type audit_event_type add value 'assignment.accepted','assignment.rejected'`).

The route becomes a thin wrapper:
```ts
const { error } = await supabase.rpc("accept_assignment", { p_assignment_id: parsed.data });
if (error) {
  if (/not your assignment|not found/i.test(error.message)) return fail("not_found", "Resource not available");
  if (/not pending/i.test(error.message)) return fail("conflict", "Assignment is no longer pending");
  return fail("internal_error", "Could not accept assignment");
}
return ok({ accepted: true });
```

**Pros:**
- **Atomic state-transition + audit** in one call (requirement #9 — "successful state transitions and audit events remain consistent" — is satisfied by construction; no partial-failure window).
- **`FOR UPDATE` row lock** makes concurrent accept/reject on the same row strictly serial (one wins, the other raises "not pending"). Stronger concurrency guarantee than Option A's count-check.
- The RPC authorizes by `agent_user_id = self_profile_id()` (not a permission code), so requirement #1 ("only the assigned agent") is enforced at the DB layer, independent of the app-layer fetch.
- State-machine enforcement is inside the RPC (the `status <> 'pending'` raise), so a direct DB call can't perform an illegal transition.
- The enum values are needed here too.

**Cons:**
- **New privileged function surface.** SECURITY DEFINER runs as `postgres`; a bug in the function body is a privilege-escalation vector. The function must be carefully reviewed (search_path pinned, no dynamic SQL, no untrusted input interpolation). This is the directive's caution: "Do not assume a SECURITY DEFINER RPC is automatically safer."
- **Inconsistent with the working landlord pattern.** The landlord approve/revoke routes use RLS, not an RPC. Adding an RPC for the agent side creates two different mechanisms for the same conceptual operation ("move an assignment out of pending"), increasing cognitive load and review burden.
- **More code surface:** 2 functions + grants + revoke + enum migration + route rewrite + RPC error-mapping. The route's error-mapping (`/not your assignment/` regex) is fragile compared to structured error codes.
- **Does not fix the underlying RLS asymmetry.** The `assignments_update_landlord`-only UPDATE policy remains; a future route that tries to let the agent UPDATE directly (e.g. a profile-scope change) would hit the same wall. Option A fixes the root policy gap; Option B works around it.
- The RPC still needs the app-layer pre-check removed or kept-as-defense-in-depth; if kept, the double-fetch (route + RPC) is two round-trips anyway.

### 6.3 Recommendation — Option A (least privilege, consistent with existing architecture)

**Option A is recommended.** Rationale:

1. **Least privilege.** A narrow RLS policy grants the agent exactly the UPDATE capability they need, on exactly the rows they own, with `WITH CHECK` preventing column tampering. A SECURITY DEFINER RPC grants the function owner (`postgres`) full access and relies on the function body to self-restrict — a larger blast radius.

2. **Architectural consistency.** The landlord-side counterpart (`landlord/agents/[id]/{approve,revoke}`) already implements the identical operation via RLS + typed client + app-layer check, and it works. Option A makes the agent side symmetric. The codebase already has 40+ SECURITY DEFINER functions for *permission-gated* operations (payouts, refunds, role assignment) where the actor is authorized by a permission code, not by row ownership; assignment accept/reject is a *row-ownership* operation, which the RLS pattern handles natively.

3. **Simpler review surface.** One policy + one enum extension + a 2-line count check is easier to audit than two new SECURITY DEFINER functions with error-mapping regexes.

4. **Fixes the root cause, not the symptom.** The defect is the missing agent-self UPDATE policy. Option A adds it. Option B leaves it missing and routes around it.

5. **Atomicity concern is manageable.** The state transition + audit non-atomicity in Option A is the **same** profile as the working landlord routes (which don't audit at all) and the majority of RLS-based mutations in the codebase. The state transition is the source of truth; audit is best-effort with server-side structured logging of audit-write failures. If strict atomicity is later deemed required, the audit write can be moved into a tiny `SECURITY DEFINER` `log_assignment_decision` helper called after the UPDATE — but that is a hardening step, not the core fix.

**Option B is the right choice if and only if** the Chief Engineer requires (a) strict atomicity of state-transition + audit in a single call, or (b) DB-layer state-machine enforcement that prevents illegal transitions even under direct DB access by the agent. Neither is indicated by the current threat model (the agent acting on their own assignment is the intended capability).

**Regardless of A or B, the following are mandatory:**
- Add `assignment.accepted` and `assignment.rejected` to the `audit_event_type` enum (both options need this).
- Add the **app-layer affected-row count check** to both routes (Option A requires it; Option B should still map the RPC's "not pending" raise to 409, not 200).
- Do **not** introduce a service-role bypass for the state transition itself (requirement #8). `serviceClient()` is only acceptable for the audit write (Option A1) or inside the SECURITY DEFINER function (Option B), both of which are trusted contexts with server-derived actor IDs.

---

## 7. Recommended implementation (Option A) — design sketch

*(Not implemented in this batch. For Chief Engineer review.)*

### 7.1 Migration (additive) — `supabase/migrations/0116_agent_assignment_self_update.sql`

```sql
-- ===========================================================================
-- Migration 0116: Agent self-update RLS for assignment accept/reject
-- ===========================================================================
-- Fixes the silent no-op where agent accept/reject returned 200 but updated
-- 0 rows (only assignments_update_landlord existed; agents had no UPDATE path).
-- Additive: one new policy + two enum values. Does NOT modify existing
-- policies, columns, constraints, or functions.
-- Rollback: see 0116_rollback.sql (drop policy + drop enum values via re-create).
-- ===========================================================================

-- 1. Agent-self UPDATE policy. Permits the assigned agent to UPDATE their own
--    assignment row. WITH CHECK prevents re-assigning to a different agent.
create policy assignments_update_agent_self on public.property_agent_assignments
  for update to authenticated
  using (agent_user_id = public.self_profile_id())
  with check (agent_user_id = public.self_profile_id());

-- 2. Audit enum values for agent-side decisions (currently absent).
alter type public.audit_event_type add value if not exists 'assignment.accepted';
alter type public.audit_event_type add value if not exists 'assignment.rejected';

-- Verification.
select '0116: agent-self UPDATE policy present' as check,
       exists (select 1 from pg_policy where polname = 'assignments_update_agent_self'
               and polrelid = 'public.property_agent_assignments'::regclass) as ok;
select '0116: assignment.accepted enum value present' as check,
       exists (select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid
               where t.typname='audit_event_type' and e.enumlabel='assignment.accepted') as ok;
select '0116: assignment.rejected enum value present' as check,
       exists (select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid
               where t.typname='audit_event_type' and e.enumlabel='assignment.rejected') as ok;
```

**Rollback (`0116_rollback.sql`):**
```sql
drop policy if exists assignments_update_agent_self on public.property_agent_assignments;
-- Enum values cannot be dropped individually in PG < 12; do NOT re-create the
-- enum (cascades to audit_logs.action column). The two added values are inert
-- if unused; rollback leaves them. Document this in the rollback header.
```
*(Note: `alter type ... add value` is not transactional in older PG; in PG 12+ it is safe inside a migration. The `if not exists` guard makes it idempotent. Dropping enum values requires re-creating the type, which cascades — so rollback intentionally leaves the enum values in place as inert.)*

### 7.2 Route changes (source) — accept + reject

For each route, replace the UPDATE + audit block:

```ts
// Accept — with affected-row count check + service-role audit
const { error, count } = await supabase
  .from("property_agent_assignments")
  .update({ status: "approved", approved_at: new Date().toISOString(), approved_by: profileId })
  .eq("id", parsed.data)
  .eq("status", "pending")
  .eq("agent_user_id", profileId);          // defense-in-depth (RLS also scopes)
if (error) return fail("internal_error", "Could not accept assignment");
if (!count) return fail("conflict", "Assignment was no longer pending");

// Audit via serviceClient (assignment.* events require service_role per the
// log_audit_event allowlist; actor is server-derived profileId, not client input).
const svc = serviceClient();
await svc.rpc("log_audit_event", {
  p_action: "assignment.accepted",
  p_resource_type: "property_agent_assignment",
  p_resource_id: parsed.data,
  p_severity: "info",
  p_actor_user_id: profileId,
});
return ok({ accepted: true });
```
- The `.eq("agent_user_id", profileId)` is belt-and-braces (RLS `assignments_update_agent_self` already enforces it).
- `count` requires the supabase-js call to include `count: "exact"` at the query-builder level; verify the typed client supports the `count` option on `.update()`. (supabase-js v2 returns `count` when `{ count: "exact" }` is passed to the update options.)
- The `serviceClient()` audit call matches the convention used elsewhere for service-side audit writes; its error is not surfaced to the client (best-effort audit, logged server-side).
- The reject route mirrors this with `status: "rejected"`, `updated_at`, and `"assignment.rejected"`.

### 7.3 Atomicity and concurrency strategy

- **Same-row concurrency (two agents, one assignment):** impossible — only one agent is assigned per row (`agent_user_id` is a single FK). Two requests from the *same* agent hitting accept concurrently: the UPDATE acquires a row-level lock; the partial unique indexes don't block (the transition leaves `(pending, approved)`); one request gets `count=1`, the other gets `count=0` (the row is no longer `pending`) → 409. Correct.
- **Cross-row concurrency (agent accepts assignment A while landlord revokes assignment B):** independent rows, independent locks; no conflict.
- **Accept + landlord-revoke on the SAME row:** the landlord's `assignments_update_landlord` policy and the agent's new `assignments_update_agent_self` policy are both UPDATE policies; Postgres ORs them at the row level. A concurrent landlord-revoke and agent-accept on the same pending row: both target `status='pending'`; the row lock serializes them; one wins (sets `revoked` or `approved`), the other gets `count=0` → 409. Correct. *(Edge case to confirm in tests: does the landlord intend to be able to revoke a pending assignment out from under an agent mid-accept? Current behavior pre-fix: landlord can, agent can't. Post-fix: both can, last-writer-wins-on-pending → 409 for the loser. This is the intended semantics.)*
- **State-transition + audit non-atomicity:** the UPDATE commits; the audit RPC runs after. If the audit RPC fails, the state has transitioned but no audit row exists. Mitigation: structured-log the audit failure server-side. The state transition is the source of truth. (If strict atomicity is required, escalate to Option B.)

### 7.4 Test matrix (regression) — to be implemented with the fix

| # | Scenario | Actor | Pre-state | Expected | Asserts |
|---|---|---|---|---|---|
| 1 | Assigned agent accepts | agent | pending | 200, row→approved, audit row written | status, approved_at, approved_by=agent, audit action=assignment.accepted |
| 2 | Assigned agent rejects | agent | pending | 200, row→rejected, audit row written | status, updated_at, audit action=assignment.rejected |
| 3 | Different agent (not assigned) accepts | other agent | pending | 404 not_found (concealment), row unchanged | no status change, no audit row |
| 4 | Landlord (not the agent) calls agent accept endpoint | landlord | pending | 404 (route fetch: agent_user_id mismatch) | row unchanged |
| 5 | Admin (no assignment) calls agent accept | admin | pending | 404 (route fetch: agent_user_id mismatch) | row unchanged |
| 6 | Accept non-pending (already approved) | agent | approved | 409 conflict, row unchanged | no double-approve, no audit row |
| 7 | Accept already-rejected | agent | rejected | 409 conflict | row unchanged |
| 8 | Reject already-approved | agent | approved | 409 conflict | row unchanged |
| 9 | Repeated accept (idempotency) | agent | pending→approved then accept again | 2nd: 409 conflict | no error 500, no spurious audit |
| 10 | Concurrent accept (same agent, 2 reqs) | agent ×2 | pending | one 200, one 409; exactly one audit row; row→approved | count invariant |
| 11 | Concurrent accept + landlord revoke (same row) | agent + landlord | pending | one wins, one 409; one audit row | no inconsistent state |
| 12 | Unauthenticated | anon | pending | 401 | no row change |
| 13 | Suspended agent | agent (suspended) | pending | 403 (requireAccountActive) | no row change |
| 14 | Invalid UUID | agent | n/a | 400 invalid_uuid | no DB call |
| 15 | Landlord approve still works (regression) | landlord | pending | 200, row→approved | assignments_update_landlord unaffected |
| 16 | Landlord revoke still works (regression) | landlord | approved | 200, row→revoked | unaffected |
| 17 | Agent cannot re-assign to another agent (WITH CHECK) | agent (hostile) | pending | UPDATE setting agent_user_id=other → blocked by WITH CHECK | row unchanged |

Tests 1–11 are the core regression suite; 12–14 are pre-existing edge cases to retain; 15–17 guard the regression boundary. Tests requiring a live DB (1, 2, 3, 6–11, 15–17) should run against a disposable TEST DB fixture; tests 4, 5, 12–14 can be unit-level with mocked clients.

---

## 8. Impact assessment

| Workflow | Impact of the defect (today) | Impact of the fix (Option A) |
|---|---|---|
| **Agent** | Accept/reject appears to succeed but does nothing. Agent sees the assignment stay `pending`; confusion + support tickets. | Accept/reject works as intended. Agent sees status transition. |
| **Landlord** | Invited agents never "accept"; landlord may re-invite or assume the agent declined. The landlord approve route works (separate path). | No change to landlord flows. Landlord approve/revoke unaffected (regression-tested). A landlord who revokes a pending assignment concurrently with an agent accept now races fairly (last-pending-writer wins, loser gets 409). |
| **Operations-admin** | Audit logs show **no** `assignment.accepted`/`assignment.rejected` events for agent decisions (the RPC fails silently). Admins cannot reconstruct agent-side decision history. | Audit logs now contain the events (via service-role audit write). Admin visibility restored. |
| **Support** | Tickets like "I clicked accept but it's still pending" — hard to diagnose because the API returns 200. | The API returns 200 only on real success; 409 on race; the row transitions. Support can trust the response. |
| **`process-agent-commissions` cron** | Reads `referral_attribution_snapshots` with `status='pending'` (commission payouts, not assignments). **Does not read `property_agent_assignments.status`.** No direct coupling to this defect. The cron is currently `PAYOUTS_ENABLED`-blocked (safety). | No impact. (Confirmed: the cron counts pending commission payout snapshots, not assignments.) |
| **`has_active_assignment` / `can_manage_property`** | These read `status='approved'`. Since agent accept never produces `approved`, an agent who "accepted" never gains property-management access via assignment. Agents only get access via the **landlord** approve route. So the defect suppresses a *secondary* access path (agent self-accept) but does not grant unintended access. | Agent self-accept now produces `approved`, so `has_active_assignment` returns true for a self-accepted agent. This is the **intended** behavior. Verify downstream routes that gate on `requireActiveAssignment` still behave correctly (they should — an approved assignment is an approved assignment regardless of who approved it). |
| **Audit/compliance** | Silent loss of agent-decision audit events. | Restored. |

**No security regression.** The fix grants the assigned agent an UPDATE capability they should have had; it does not grant any cross-tenant or cross-agent capability (the `WITH CHECK` + the app-layer `.eq("agent_user_id", profileId)` + the existing SELECT policy's `agent_user_id = self_profile_id()` all scope to self). Requirement #3 ("an agent cannot act on another agent's assignment by manipulating an ID") is preserved: the `agent_user_id` is never client-supplied (derived from `requireAccountActive` → `self_profile_id`), and RLS re-asserts it.

---

## 9. Verification performed (this batch)

| Gate | Method | Result |
|---|---|---|
| Source inspection | Read accept/reject/list/detail routes, landlord approve/revoke, authorization helpers, typed client, response helpers | Root cause confirmed in source |
| Migration history | Traced `0005`, `0013c`, `0023`, `0084`, `0019`, `0077`, `0114`; repo-wide grep for UPDATE policies + enum values | Only `assignments_update_landlord` exists; `assignment.accepted`/`rejected` absent |
| Live TEST DB (read-only) | `scripts/batch4_assignment_defect_probe.mjs` — `BEGIN READ ONLY`, selects from `pg_class`/`pg_policy`/`pg_enum`/`pg_proc`/`pg_indexes`/`information_schema` | Confirms: RLS on, not forced; 4 policies (no agent-self UPDATE); enum lacks accepted/rejected; 1 log_audit_event overload; 0084 index present |
| Downstream coupling | Read `process-agent-commissions` cron | No direct coupling to assignment status |
| Test coverage | grep `src/__tests__` for accept/reject handler imports | **No existing test imports the accept/reject route handlers** (only the list route is tested in `api2_batch6`). This is a pre-existing test-coverage gap. |
| Working tree (no source changes) | `git diff --name-only` | 0 tracked changes (investigation-only batch) |

### 9.1 Skipped tests / limitations (per directive §6)

- **No accept/reject operations were run against real assignments** (per directive). The defect's preconditions were confirmed by inspecting the deployed RLS policies + enum directly (read-only), which is sufficient proof without side effects.
- **No Vitest run.** No source changed; the existing suite is unaffected. The new test matrix in §7.4 is a *proposal* for the implementation batch, not executed here.
- **No HTTP integration suites.** Would create real assignments (side effects) — out of scope for an investigation-only batch.
- **The probe script is local-only.** `scripts/batch4_assignment_defect_probe.mjs` is untracked tooling, **not staged** in the commit (per directive "stage only the approved documentation files"). It remains in the working tree for re-runs.
- **Atomicity of Option A is a design judgment.** The non-atomic state-transition + audit is acceptable given the existing codebase convention (landlord approve/revoke doesn't audit at all); if the Chief Engineer requires strict atomicity, Option B is the alternative.

---

## 10. Rollback plan (for the future implementation batch)

- **Migration rollback:** `0116_rollback.sql` drops `assignments_update_agent_self`. The two added enum values (`assignment.accepted`, `assignment.rejected`) are left in place (dropping enum values requires re-creating the type, which cascades to `audit_logs.action` — not worth the risk; the values are inert if unused).
- **Source rollback:** revert the two route files to their pre-fix state (the `ok(...)`-without-count-check version). This reintroduces the silent no-op — acceptable only as a rollback, not as a steady state.
- **Behavior on rollback:** agent accept/reject returns to silent-no-op. No data corruption (the fix only adds a capability; removing it removes the capability). Any assignments transitioned by the fix remain in their new state.
- **Forward-fix after rollback:** re-apply `0116` + route changes.

---

## 11. Unresolved questions and approval requirements

1. **Is agent self-accept the intended product behavior?** The routes exist and are named "accept"/"reject", implying the agent is meant to be able to accept an invitation. But the current `approved_by` semantics (set by landlord approve) vs. agent-accept (should `approved_by` be the agent? the route sketch sets `approved_by = profileId`) needs product confirmation. *Recommendation: agent accept sets `approved_by = agent_profileId` (the agent accepted responsibility); landlord approve sets `approved_by = landlord_profileId`. The column already supports either.*
2. **Option A vs Option B decision.** This document recommends A. The Chief Engineer's call on whether strict atomicity (Option B) is required.
3. **Audit-caller convention.** Option A1 uses `serviceClient()` for the audit RPC (because `assignment.*` events require `service_role` per the `log_audit_event` allowlist). Confirm this is acceptable, or authorize extending the `v_user_events` allowlist to let authenticated agents log `assignment.accepted`/`assignment.rejected` directly (avoids service-role for audit, but widens the authenticated-caller audit surface).
4. **Concurrent landlord-revoke + agent-accept on the same pending row.** Post-fix, both can transition the row; last-writer-wins-on-pending. Confirm this is the intended semantics (vs. e.g. landlord revoke should always win). *Recommendation: last-writer-wins is correct and symmetric.*
5. **Separate audit gap on landlord approve/revoke.** Those routes do not call `log_audit_event` at all. Out of scope here, but should be tracked for a separate authorization.
6. **Test infrastructure.** The regression matrix (§7.4) needs a disposable TEST DB fixture that can create+transition assignments. Confirm the test harness used by GAP-F3 (which provisioned real TEST accounts) is available for this, or authorize a fixture-creation approach.

**This batch implements none of the above.** Awaiting Chief Engineer authorization for the implementation batch (migration `0116` + route changes + test matrix).

---

## 12. Conclusion

The agent assignment accept/reject silent no-op is **confirmed** with evidence from both the current source and the live TEST database (read-only). The root cause is the absence of an agent-self UPDATE RLS policy on `property_agent_assignments` (compounded by an audit RPC that always fails on the non-existent `assignment.accepted`/`assignment.rejected` enum values). The landlord-side counterpart routes work via the same code pattern, proving the asymmetry is solely the policy gap.

**Investigation-phase recommendation was Option A.** The Chief Engineer reviewed the published investigation (`b8ab9df`), accepted the root-cause findings, and selected **Option B** as the design direction: a narrowly scoped, atomic SECURITY DEFINER transition function that does its own authorization (because it runs with elevated privileges), with RLS remaining authoritative for ordinary data access and **no** broad agent UPDATE policy or service-role bypass added as a shortcut.

The six §11 questions are resolved in §13; the final implementation design (covering all eight mandated points) is in §14. The investigation-phase Option A sketch (§7) is retained for the record but is superseded by §14.

**No source, schema, RLS, migration, or database changes were made in this batch (design gate).** This document is the final design. Stopping for Chief Engineer implementation authorization before any application/DB changes.

---

## 13. Resolution of the §11 unresolved questions

The Chief Engineer's design decision (Option B) resolves each question as follows. The resolutions are **binding inputs** to the §14 final design.

**Q1 — Is agent self-accept the intended product behavior? (and `approved_by` semantics)**
**Resolved: YES.** Agent self-accept is the intended behavior — the routes exist and are named "accept"/"reject", and the product model is that an invited agent confirms or declines the invitation. The `approved_by`/`approved_at` columns are set to the **agent's** `profile_id` and `now()` on accept (the agent accepted responsibility), and to `NULL` on reject. The landlord-side approve route continues to set `approved_by`/`approved_at` to the **landlord's** `profile_id`. Both are legitimate writers of those columns; the audit `new_value` jsonb records who acted and which path was taken, so the two flows are distinguishable in the audit trail. No schema change to `approved_by` is needed (it is already a nullable `uuid` FK to `profiles`).

**Q2 — Option A vs Option B.**
**Resolved: Option B**, per Chief Engineer decision. A narrowly scoped, atomic SECURITY DEFINER transition function. Rationale accepted: strict atomicity of state-transition + audit in a single DB call; DB-enforced identity and state machine (independent of the app layer); no broad agent UPDATE RLS policy and no service-role bypass introduced as a shortcut. The function enforces its own authorization because it executes with elevated privileges.

**Q3 — Audit-caller convention.**
**Resolved: direct INSERT into `audit_logs` inside the SECURITY DEFINER function, with a literal action string — NOT `log_audit_event`, and NOT an enum change.** This is the established convention used by `approve_verification_case_atomic`/`reject_verification_case` (migration `0103`) and the verification submit/resubmit RPCs. Key facts established by read-only inspection this gate:
- `audit_logs.action` is a **free-text `text` column** — there is **no CHECK constraint** enforcing `audit_event_type` membership on the column. The enum cast lives only *inside* `log_audit_event`'s body.
- Therefore a SECURITY DEFINER function can `INSERT INTO audit_logs (action, ...) VALUES ('assignment.accepted', ...)` directly, with **no migration to add enum values** and **no service-role audit call**.
- `audit_logs` is append-only (triggers `audit_logs_no_update`/`audit_logs_no_delete` + `REVOKE UPDATE, DELETE` from `authenticated`/`service_role` + `FORCE RLS`, migration `0105`). A direct INSERT by the SECURITY DEFINER function (running as owner `postgres`) is permitted — it is the same path `approve_verification_case_atomic` uses.
- This avoids widening the `log_audit_event` `v_user_events` allowlist (which would let any authenticated caller log `assignment.*` events) and avoids a service-role audit round-trip from the route. The audit row is atomic with the state transition by construction.
- **The two enum values (`assignment.accepted`/`assignment.rejected`) are NOT added to the `audit_event_type` enum.** They live only as literal text in `audit_logs.action`. (If a future caller wants to log these via `log_audit_event`, the enum would then need extending — but the §14 design does not use `log_audit_event` for these events.)

**Q4 — Concurrent landlord-revoke + agent-accept on the same pending row.**
**Resolved: `FOR UPDATE` row lock serializes; the loser gets an explicit, mapped error (not a silent 200).** Both the agent transition function and the existing landlord revoke route target `status='pending'`. The transition function takes a `SELECT ... FOR UPDATE` row lock at the start; the landlord route's `.update(...)` also acquires the row lock. The first to lock wins and transitions the row (`pending → approved` or `pending → revoked`); the second finds the row no longer `pending` and raises an explicit exception (`'Assignment is no longer pending (status: revoked)'` / `'... (status: approved)'`), which the route maps to HTTP **409 conflict**. This is symmetric and correct — there is no "landlord always wins" special case. (Note: the landlord approve/revoke routes currently use the RLS-bound typed client with `if (error)`-only checks and **also lack a count check**; they are out of scope for this design gate but the same no-op risk technically exists there. Tracked in §14.7 as a follow-up, NOT implemented here.)

**Q5 — Separate audit gap on landlord approve/revoke.**
**Resolved: out of scope for this design gate; tracked as a follow-up.** The landlord approve/revoke routes do not call `log_audit_event` and do not write audit rows. This is a pre-existing audit gap on the landlord side. It is **not** addressed by the Option B design (which only adds the agent-side atomic function). §14.7 records it as a recommended follow-up under separate authorization. The Option B design does not regress it (the landlord routes are untouched).

**Q6 — Test infrastructure.**
**Resolved: the regression suite uses the existing GAP-F3 TEST-DB fixture approach + unit tests with mocked clients.** The live-DB tests (agent isolation, cross-agent ID manipulation, state transitions, concurrency, audit consistency) run against the disposable TEST database using the same read/write fixture provisioning pattern GAP-F3 used (real TEST accounts + assignments created by the landlord INSERT policy, then transitioned by the function under test). The no-DB tests (UUID validation, auth gating, error-code mapping, no-swallowed-error assertions) run as Vitest unit tests with mocked supabase clients (the `wireFrom` pattern already used in `api2_batch6_consistency.test.ts`). The §14.8 matrix marks each row DB vs unit. No new test harness is built; the existing one is reused.

---

## 14. Final implementation design — Option B (atomic SECURITY DEFINER transition function)

*Design only. Not implemented in this gate. For Chief Engineer implementation authorization.*

### 14.1 Overview and architecture

Two new PL/pgSQL functions, `public.accept_assignment(uuid)` and `public.reject_assignment(uuid, text)`, each `SECURITY DEFINER`, that perform — in a single atomic transaction — (a) identity resolution via `auth.uid()` → `self_profile_id()`, (b) account-active check, (c) `SELECT ... FOR UPDATE` row lock, (d) explicit ownership + current-state validation, (e) the `UPDATE` to the terminal status, and (f) a direct `INSERT INTO audit_logs` with a literal action string. The route handlers become thin wrappers that call the function via the RLS-bound typed client, map RPC errors to stable HTTP codes, and **never** return HTTP 200 unless the function committed the transition.

**Architecture preserved (per directive):**
- **RLS remains authoritative for ordinary data access.** The existing four policies on `property_agent_assignments` are **unchanged**. No broad agent UPDATE policy is added. No service-role bypass is added to the route. Ordinary SELECT/INSERT/DELETE continue to be RLS-gated exactly as today.
- **The new function enforces its own narrowly defined authorization** because it runs as `postgres` (SECURITY DEFINER). It does **not** rely on RLS for its UPDATE — it re-validates `agent_user_id = self_profile_id()` explicitly inside the function body (defense-in-depth, and the only authorization path for the elevated write).
- **The function is single-purpose and non-reusable.** It accepts only an assignment id (and, for reject, an optional reason). It does not accept a target status, an actor id, or any client-supplied identity. It cannot be repurposed to transition arbitrary rows or to act as a generic privilege-escalation primitive.

The design mirrors the proven `approve_verification_case_atomic`/`reject_verification_case` template (migration `0103`), which is the established codebase convention for atomic state-transition + audit RPCs.

### 14.2 Migration — `supabase/migrations/0116_agent_assignment_transition_rpc.sql`

```sql
-- ===========================================================================
-- NetLodge — Migration 0116: Atomic agent assignment accept/reject RPC
-- ===========================================================================
-- Fixes the silent no-op where agent accept/reject returned HTTP 200 while
-- updating 0 rows (only assignments_update_landlord existed; agents had no
-- UPDATE path; routes checked 'if (error)' only, no affected-row count; and
-- the log_audit_event RPC failed on absent enum values, swallowed).
--
-- DESIGN (Option B, Chief Engineer-approved):
--   Two narrowly-scoped SECURITY DEFINER functions that do their own
--   authorization (agent_user_id = self_profile_id()) and perform the
--   state transition + audit insert atomically. RLS is NOT modified — no
--   broad agent UPDATE policy is added. The functions run as postgres and
--   re-validate identity explicitly.
--
-- CONVENTIONS (mirrors approve_verification_case_atomic, migration 0103):
--   - SECURITY DEFINER, SET search_path = 'public', 'auth'
--   - self_profile_id() + is_account_active() gates
--   - SELECT ... FOR UPDATE row lock
--   - explicit current-state validation
--   - direct INSERT INTO audit_logs (action is free-text; no enum change)
--   - GRANT EXECUTE TO authenticated; REVOKE FROM PUBLIC, anon
--
-- NON-DESTRUCTIVE: no existing policy/column/constraint/function is modified.
-- Rollback: see 0116_rollback.sql (drops the two functions).
-- ===========================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. accept_assignment(p_assignment_id uuid) → uuid
-- ---------------------------------------------------------------------------
-- The assigned agent accepts a pending invitation. Transitions pending →
-- approved, sets approved_at/approved_by to the agent, writes an atomic
-- audit row. Returns the assignment id on success; raises on any failure.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_assignment(p_assignment_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
declare
  v_actor uuid;
  v_row   public.property_agent_assignments;
begin
  -- 1. Identity from auth.uid() — NEVER client-supplied.
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated' using ERRCODE = '42501';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active' using ERRCODE = '42501';
  end if;

  -- 2. Lock the row FOR UPDATE. not found → 404-mappable.
  select * into v_row
    from public.property_agent_assignments
    where id = p_assignment_id
    for update;
  if not found then
    raise exception 'Assignment not found' using ERRCODE = 'P0002';
  end if;

  -- 3. DB-enforced identity: only the assigned agent may transition this row.
  --    (The function runs as postgres; this check is the authorization.)
  if v_row.agent_user_id <> v_actor then
    raise exception 'Not your assignment' using ERRCODE = '42501';
  end if;

  -- 4. Explicit current-state validation: only pending → approved is legal.
  if v_row.status <> 'pending' then
    raise exception 'Assignment is not pending (status: %)', v_row.status
      using ERRCODE = '55006';
  end if;

  -- 5. The transition.
  update public.property_agent_assignments
    set status       = 'approved',
        approved_at  = now(),
        approved_by  = v_actor,
        updated_at   = now()
    where id = p_assignment_id;

  -- 6. Atomic audit insert. action is free-text (no enum). Append-only table.
  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity,
     previous_value, new_value)
  values
    ('assignment.accepted', v_actor, 'property_agent_assignment',
     p_assignment_id, 'info',
     jsonb_build_object('status', v_row.status),
     jsonb_build_object('status', 'approved', 'approved_by', v_actor));

  return p_assignment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. reject_assignment(p_assignment_id uuid, p_reason text) → uuid
-- ---------------------------------------------------------------------------
-- The assigned agent rejects a pending invitation. Transitions pending →
-- rejected, records the optional reason, writes an atomic audit row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_assignment(
  p_assignment_id uuid,
  p_reason        text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'auth'
AS $$
declare
  v_actor uuid;
  v_row   public.property_agent_assignments;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated' using ERRCODE = '42501';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active' using ERRCODE = '42501';
  end if;

  -- Reason length bound (defense-in-depth; route also validates).
  if p_reason is not null and length(p_reason) > 500 then
    raise exception 'Reason too long (max 500 chars)' using ERRCODE = '22023';
  end if;

  select * into v_row
    from public.property_agent_assignments
    where id = p_assignment_id
    for update;
  if not found then
    raise exception 'Assignment not found' using ERRCODE = 'P0002';
  end if;

  if v_row.agent_user_id <> v_actor then
    raise exception 'Not your assignment' using ERRCODE = '42501';
  end if;

  if v_row.status <> 'pending' then
    raise exception 'Assignment is not pending (status: %)', v_row.status
      using ERRCODE = '55006';
  end if;

  update public.property_agent_assignments
    set status          = 'rejected',
        rejection_reason = p_reason,
        updated_at       = now()
    where id = p_assignment_id;

  insert into public.audit_logs
    (action, actor_user_id, resource_type, resource_id, severity,
     previous_value, new_value)
  values
    ('assignment.rejected', v_actor, 'property_agent_assignment',
     p_assignment_id, 'info',
     jsonb_build_object('status', v_row.status),
     jsonb_build_object('status', 'rejected', 'reason', p_reason));

  return p_assignment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Grants — authenticated only; revoke PUBLIC/anon (defense-in-depth)
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.accept_assignment(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_assignment(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.accept_assignment(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_assignment(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.reject_assignment(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_assignment(uuid, text) FROM anon;

-- ---------------------------------------------------------------------------
-- 4. Post-condition verification (run on apply; fails the migration if wrong)
-- ---------------------------------------------------------------------------
SELECT '0116: accept_assignment exists' AS check,
       EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
               WHERE n.nspname='public' AND p.proname='accept_assignment') AS ok;
SELECT '0116: reject_assignment exists' AS check,
       EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
               WHERE n.nspname='public' AND p.proname='reject_assignment') AS ok;
SELECT '0116: no new RLS policy on property_agent_assignments' AS check,
       (SELECT count(*) FROM pg_policy
        WHERE polrelid='public.property_agent_assignments'::regclass) = 4 AS ok;

COMMIT;
```

**Rollback — `supabase/migrations/0116_rollback.sql`:**
```sql
-- Rollback migration 0116. Drops the two functions. No data is changed:
-- the functions only added capability; removing them removes the capability.
-- Any assignments transitioned by the functions remain in their new state
-- (approved/rejected) with their audit rows (audit_logs is append-only and
-- is NOT touched). Existing RLS policies were never modified.
DROP FUNCTION IF EXISTS public.accept_assignment(uuid);
DROP FUNCTION IF EXISTS public.reject_assignment(uuid, text);
```

### 14.3 Existing RLS policies and constraints — review (unchanged)

Per the directive, the design **does not modify any existing RLS policy or constraint**. The review confirms they remain correct and that the new function is compatible:

| Object | Current state | Action | Why |
|---|---|---|---|
| `assignments_select_landlord_or_agent` (SELECT) | agent can read own row | **unchanged** | The route's pre-check fetch (and the function's `SELECT ... FOR UPDATE`) run as `postgres` (SECURITY DEFINER), so RLS does not gate them. The agent's own GET routes still rely on this policy. |
| `assignments_insert_landlord` (INSERT) | landlord-only | **unchanged** | Assignments are still created only by landlords. |
| `assignments_update_landlord` (UPDATE) | landlord-only | **unchanged** | The agent's transition goes through the SECURITY DEFINER function (runs as owner, bypasses RLS), **not** through this policy. The landlord approve/revoke routes continue to use this policy. **No broad agent UPDATE policy is added.** |
| `assignments_delete_admin` (DELETE) | admin-only | **unchanged** | Unaffected. |
| `CHECK agent_user_id <> landlord_user_id` | prevents self-delegation | **unchanged** | The function never changes `agent_user_id` or `landlord_user_id`. |
| `property_agent_assignments_one_approved_idx` (UNIQUE, `status='approved'`) | one approved per (property, agent) | **unchanged** | Accept sets `status='approved'`; the partial unique index enforces at most one approved. The function's `status='pending'` guard means a second accept of an already-approved row is blocked before the UPDATE (raises "not pending"). Compatible. |
| `property_agent_assignments_one_active_per_agent_idx` (UNIQUE, `status IN ('pending','approved')`, migration `0084`) | one pending-or-approved per (property, agent) | **unchanged** | The function transitions a row *out of* `(pending, approved)` (to `approved` or `rejected`). `pending → approved` stays inside the set (one row); `pending → rejected` leaves it. No violation possible from a single transition. Compatible. |
| `set_updated_at` trigger (BEFORE UPDATE) | maintains `updated_at` | **unchanged** | The function sets `updated_at = now()` explicitly; the trigger is harmless (sets it again to the same value). |
| `audit_logs` append-only (triggers + REVOKE + FORCE RLS) | no UPDATE/DELETE | **unchanged** | The function does INSERT only. Compatible. |

**Conclusion: zero existing-policy/constraint changes.** The function is purely additive.

### 14.4 SECURITY DEFINER safety (mandated point 5)

| Requirement | How the design satisfies it |
|---|---|
| **Fixed `search_path`** | Both functions declare `SET search_path = 'public', 'auth'`. All unqualified references resolve to `public` (tables, functions) or `auth` (auth.uid). No unqualified name can be hijacked by a schema-search-path attack. (Mirrors `approve_verification_case_atomic`.) |
| **Minimal grants** | `GRANT EXECUTE TO authenticated` only. `REVOKE FROM PUBLIC, anon`. `service_role` is not granted (it does not need the function — it already bypasses RLS). No table-level grants are added or changed. |
| **Explicit authorization checks** | (a) `v_actor := self_profile_id()` — identity derived from `auth.uid()`, never a parameter. (b) `is_account_active(v_actor)` — suspension gate. (c) `v_row.agent_user_id <> v_actor → raise 'Not your assignment'` — the core authorization: only the assigned agent. This check runs *inside* the function, after the `FOR UPDATE` lock, on the locked row. |
| **No generic / reusable privilege escalation** | The function accepts **only** `p_assignment_id` (and `p_reason` for reject). It does **not** accept: a target status, an actor id, a tenant id, a property id, or any "on behalf of" parameter. It transitions exactly one row, by id, to exactly one hardcoded terminal status, only if the caller is that row's assigned agent. It cannot be repurposed to transition any other row, to set any other status, or to act as any other user. It is the narrowest possible elevated primitive. |
| **No dynamic SQL** | The function body is static PL/pgSQL — no `EXECUTE`, no string interpolation into SQL. No SQL-injection surface. |
| **Owner = postgres** | `SECURITY DEFINER` runs as the function owner. The migration is applied by the postgres role, so the owner is `postgres`. The function can read/update `property_agent_assignments` and insert into `audit_logs` despite RLS — this is the intended, minimal elevation. |
| **Error codes** | Explicit `USING ERRCODE` on every raise so the route can map by code, not by fragile message regex: `42501` (insufficient_privilege) for auth/identity failures; `P0002` (not_found) — actually use `P0002` is undefined_object; for not-found we use a custom `PT404` SQLSTATE (in the `PT` user-defined range) — see §14.6 for the exact mapping; `55006` (object_not_in_prerequisite_state) for wrong-status; `22023` (invalid_parameter_value) for bad reason length. |

### 14.5 Behavior matrix (mandated point 3)

| Scenario | Function path | Route response | DB effect | Audit row |
|---|---|---|---|---|
| **Missing row** (id does not exist) | `SELECT ... FOR UPDATE` → `not found` → raise `PT404 'Assignment not found'` | **404** `not_found` "Resource not available" | none | none |
| **Unauthorized agent** (row exists, `agent_user_id ≠ caller`) | `FOR UPDATE` locks row → `agent_user_id <> v_actor` → raise `42501 'Not your assignment'` | **404** `not_found` "Resource not available" (concealment — same as missing, to avoid leaking existence) | none | none |
| **Unauthenticated** (no session) | `self_profile_id()` returns null → raise `42501 'Not authenticated'` | **401** (caught by `requireAccountActive` → `AuthError(401)` before the RPC is even called) | none | none |
| **Suspended account** | `is_account_active()` false → raise `42501 'Account not active'` | **403** (caught by `requireAccountActive` → `AuthError(403)` before the RPC) | none | none |
| **Invalid state — already approved** | `status <> 'pending'` → raise `55006 'Assignment is not pending (status: approved)'` | **409** `conflict` "Assignment is already approved" | none | none |
| **Invalid state — already rejected** | raise `55006 '... (status: rejected)'` | **409** `conflict` "Assignment is already rejected" | none | none |
| **Invalid state — revoked/expired** | raise `55006 '... (status: revoked/expired)'` | **409** `conflict` "Assignment is no longer pending" | none | none |
| **Valid accept** (agent owns pending row) | lock → validate → `UPDATE pending→approved` → audit INSERT → return id | **200** `{ data: { accepted: true, assignment_id } }` | row → `approved`, `approved_at`, `approved_by=agent` | `assignment.accepted` row written |
| **Valid reject** | lock → validate → `UPDATE pending→rejected` → audit INSERT → return id | **200** `{ data: { rejected: true, assignment_id } }` | row → `rejected`, `rejection_reason` | `assignment.rejected` row written |
| **Concurrent: two accepts, same row, same agent** | First locks + transitions; second's `FOR UPDATE` waits, then sees `status='approved'` → raise `55006` | first **200**, second **409** | exactly one transition | exactly one audit row |
| **Concurrent: agent accept + landlord revoke, same pending row** | Whichever locks first wins; the other sees the new status → raise `55006` | one **200**, one **409** | one transition | one audit row (agent path) / none (landlord path — pre-existing gap) |
| **Repeated accept** (idempotent retry after success) | 2nd call: `status='approved'` → raise `55006` | **409** `conflict` "Assignment is already approved" | none (already approved) | none (no second audit row — correct; the transition already happened) |
| **Cross-agent ID manipulation** (agent A supplies agent B's assignment id) | `agent_user_id <> v_actor` → raise `42501` → mapped to **404** (concealment) | **404** `not_found` | none | none |
| **Landlord calls agent endpoint** with their own assignment id | landlord is not the `agent_user_id` → raise `42501` → **404** | **404** | none | none |
| **Invalid UUID** | route validates before RPC (`uuidSchema`) | **400** `invalid_uuid` | none | none |
| **Reject with reason > 500 chars** | route validates (zod `max(500)`) before RPC; function also enforces → raise `22023` | **400** `validation_failed` | none | none |
| **RPC raises an unexpected error** (e.g. DB connectivity) | PostgREST returns `{code, message}` | **500** `internal_error` (default); error is **logged server-side**, never swallowed | none | none |

**Key invariant: the route NEVER returns HTTP 200 unless the function committed both the UPDATE and the audit INSERT.** Any raise → mapped error → no 200. This eliminates the silent no-op.

### 14.6 Route changes (mandated point 6) — `accept/route.ts` and `reject/route.ts`

The route handlers are rewritten as thin wrappers. Identity and status are **never** client-supplied; the function derives identity from `auth.uid()` and validates status internally.

```ts
// src/app/api/v1/agent/assignments/[id]/accept/route.ts
/**
 * POST /api/v1/agent/assignments/[id]/accept — agent accepts a pending
 * assignment invitation. Delegates to the atomic accept_assignment() RPC,
 * which enforces identity (auth.uid → self_profile_id), account-active,
 * row lock, ownership, and pending-state, and writes the audit row — all
 * in one transaction. The route never returns 200 unless the RPC committed.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid assignment id");

    // Identity + account-active gate. profileId is server-derived; never
    // passed to the RPC (the RPC derives it from auth.uid() again).
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:agent:assignment:accept`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("accept_assignment", {
      p_assignment_id: parsed.data,
    });

    // NO swallowed errors. Every RPC error is mapped to a stable HTTP code.
    if (error) {
      return mapAssignmentRpcError(error);
    }
    // data is the returned assignment id (function committed transition + audit).
    return ok({ accepted: true, assignment_id: data });
  });
}

// Shared error mapper (extracted to a helper, used by both accept + reject).
// Maps by Postgres SQLSTATE, not by message regex, for stability.
function mapAssignmentRpcError(error: PostgrestError): Response {
  // 42501 = insufficient_privilege. Covers: not authenticated, account not
  // active, and 'Not your assignment'. All map to 404 (concealment) EXCEPT
  // unauthenticated/suspended, which requireAccountActive already handled
  // before the RPC. So a 42501 here means 'not your assignment' → 404.
  if (error.code === "42501") return fail("not_found", "Resource not available");
  // PT404 = user-defined SQLSTATE for 'Assignment not found' → 404.
  if (error.code === "PT404") return fail("not_found", "Resource not available");
  // 55006 = object_not_in_prerequisite_state → wrong status → 409.
  if (error.code === "55006") return fail("conflict", extractStatusMessage(error) ?? "Assignment is no longer pending");
  // 22023 = invalid_parameter_value → bad reason length → 400.
  if (error.code === "22023") return fail("validation_failed", "Invalid request");
  // Anything else: log and 500. Never swallow.
  console.error("[agent/assignment] RPC failed", { code: error.code, message: error.message });
  return fail("internal_error", "Could not complete the request");
}
```

The reject route is identical in structure, calling `reject_assignment` with `{ p_assignment_id, p_reason }` (reason from a validated zod body, `z.string().max(500).optional()`), and returning `{ rejected: true, assignment_id }`.

**Mandated point 6 compliance:**
- **No client-supplied identity:** `profileId` comes from `requireAccountActive()` (server-derived from the session); it is **not** passed to the RPC. The RPC re-derives identity from `auth.uid()`.
- **No trusted status:** the route passes no status; the function hardcodes the terminal status and validates `pending`.
- **No false HTTP 200:** the route returns `ok(...)` **only** when `error` is falsy AND `data` (the returned assignment id) is present. Any RPC error → mapped non-200.
- **Stable error mapping:** by SQLSTATE code (`42501`/`PT404`/`55006`/`22023`/other), not by message regex. The `extractStatusMessage` helper pulls the parenthetical `(status: X)` from the function's raise message for a precise 409 body, with a fallback.
- **No swallowed DB/audit errors:** every `error` branch returns a response or logs + 500. The `await` result is always inspected. The audit is inside the RPC transaction (not a separate call), so there is no separate audit error to swallow.

**Note on `PT404`:** Postgres allows user-defined SQLSTATE codes in the `PT`–`PZ` range. The migration's raise uses `using ERRCODE = 'PT404'`. (If the project prefers a standard code, `P0002` (undefined_object) is the closest standard code for "not found"; the design uses `PT404` for explicitness but this is adjustable at implementation time. Either way, the route maps it to 404.)

### 14.7 Atomicity, concurrency, and the existing landlord routes

**Atomicity (mandated point 1 + 4):** the `UPDATE` and the `INSERT INTO audit_logs` run in the same function transaction. If either fails, both roll back — there is no window where the state transitioned without an audit row, or an audit row exists without a transition. This satisfies "successful state transitions and audit events remain consistent" by construction (the gap Option A had).

**Row locking (mandated point 1):** `SELECT ... FOR UPDATE` at the top of the function locks the row for the duration of the transaction. Concurrent calls on the same row serialize on this lock; the second caller, after acquiring the lock, re-reads `v_row.status` and sees the new (non-pending) status → raises `55006` → 409.

**Current-state validation (mandated point 1):** explicit `if v_row.status <> 'pending' then raise`. This is the DB-enforced state machine: only `pending → approved` (accept) and `pending → rejected` (reject) are legal. A direct privileged UPDATE bypassing the function could still set an illegal transition, but only `postgres`/`service_role` can do that — and the function is the only sanctioned path for agents. (If stricter DB-level enforcement is later wanted, a `BEFORE UPDATE OF status` trigger mirroring `verification_cases_guard_status_transition` (migration `0103`) could be added; that is a separate hardening, not required for this fix.)

**Concurrency with the landlord routes:** the landlord approve/revoke routes use the RLS-bound typed client's `.update(...)` which also takes a row lock. A concurrent agent-accept + landlord-revoke on the same pending row: one locks first and transitions; the other (agent path: function re-reads status → raise; landlord path: `.update(...).eq("status","pending")` matches 0 rows). **However**, the landlord routes currently check `if (error)` only — so the landlord-side loser would currently return a **false 200** (the same class of no-op this fix addresses on the agent side). This is a **pre-existing landlord-side defect, out of scope for this design gate**, recorded as a follow-up: the landlord approve/revoke routes should also adopt a count check or migrate to their own atomic RPC. §14.10 tracks it.

### 14.8 Regression test matrix (mandated point 8)

Tests are split: **DB** (live TEST database, disposable fixtures) and **unit** (Vitest, mocked supabase client). DB tests use the GAP-F3 fixture-provisioning pattern (real TEST accounts + landlord-created assignments). The matrix supersedes the investigation-phase §7.4 sketch.

| # | Category | Scenario | Type | Expected |
|---|---|---|---|---|
| 1 | Agent isolation | Assigned agent accepts own pending assignment | DB | 200; row→approved; approved_by=agent; audit row `assignment.accepted` |
| 2 | Agent isolation | Assigned agent rejects own pending assignment | DB | 200; row→rejected; rejection_reason set; audit row `assignment.rejected` |
| 3 | Cross-agent ID manipulation | Agent A calls accept with agent B's assignment id | DB | 404 not_found; row unchanged; no audit row |
| 4 | Cross-agent ID manipulation | Agent A calls reject with agent B's assignment id | DB | 404 not_found; row unchanged; no audit row |
| 5 | Landlord isolation | Landlord calls agent accept endpoint with their own assignment id | DB | 404 not_found (landlord ≠ agent_user_id); row unchanged |
| 6 | Landlord isolation | Admin calls agent accept endpoint | DB | 404 not_found (admin ≠ agent_user_id, unless admin is the assigned agent); row unchanged |
| 7 | Missing row | Accept non-existent id | DB | 404 not_found; no DB write; no audit row |
| 8 | Missing row | Reject non-existent id | DB | 404 not_found |
| 9 | State transitions | Accept already-approved assignment | DB | 409 conflict "already approved"; row unchanged; no second audit row |
| 10 | State transitions | Accept already-rejected assignment | DB | 409 conflict; row unchanged |
| 11 | State transitions | Reject already-approved assignment | DB | 409 conflict; row unchanged |
| 12 | State transitions | Accept revoked assignment | DB | 409 conflict "no longer pending"; row unchanged |
| 13 | State transitions | Accept expired assignment | DB | 409 conflict; row unchanged |
| 14 | No-op prevention (regression) | Valid accept returns 200 ONLY when row changed | DB | assert: 200 ⇒ status changed ⇒ exactly one audit row |
| 15 | No-op prevention (regression) | Any non-200 ⇒ row unchanged ⇒ no audit row | DB | assert across scenarios 3–13 |
| 16 | Concurrency | Two concurrent accepts, same row, same agent | DB | one 200, one 409; exactly one audit row; row→approved |
| 17 | Concurrency | Concurrent accept + reject, same row, same agent | DB | one 200, one 409; exactly one transition + one audit row |
| 18 | Concurrency | Concurrent agent-accept + landlord-revoke, same pending row | DB | one wins (200 or landlord-200), one 409; row in exactly one terminal state |
| 19 | Audit consistency | Accept audit row: action, actor, resource, prev/new value | DB | audit row matches: action=`assignment.accepted`, actor=agent, resource_type=`property_agent_assignment`, resource_id=assignment, prev=`{status:pending}`, new=`{status:approved,approved_by:agent}` |
| 20 | Audit consistency | Reject audit row fields | DB | same for `assignment.rejected` with reason |
| 21 | Audit consistency | Audit row is atomic with transition | DB | inject a failure between UPDATE and INSERT (via test-only wrapper) ⇒ both roll back (or: assert no audit row exists without a matching transition in production data) |
| 22 | Audit consistency | No `assignment.accepted`/`rejected` rows for failed transitions | DB | query audit_logs after scenarios 3–13 ⇒ zero such rows |
| 23 | Repeated request (idempotency) | Accept, then accept again (same agent) | DB | 1st 200, 2nd 409; one audit row total |
| 24 | Repeated request | Reject, then reject again | DB | 1st 200, 2nd 409; one audit row total |
| 25 | Auth gating | Unauthenticated accept | unit | 401 (requireAccountActive throws before RPC); RPC not called |
| 26 | Auth gating | Suspended agent accept | unit | 403; RPC not called |
| 27 | Validation | Malformed UUID | unit | 400 invalid_uuid; RPC not called |
| 28 | Validation | Reject reason > 500 chars | unit | 400 validation_failed; RPC not called |
| 29 | Error mapping | RPC error code 42501 → 404 | unit | mocked RPC returns 42501 ⇒ 404 not_found |
| 30 | Error mapping | RPC error code PT404 → 404 | unit | mocked ⇒ 404 not_found |
| 31 | Error mapping | RPC error code 55006 → 409 | unit | mocked ⇒ 409 conflict with status in message |
| 32 | Error mapping | RPC error code 22023 → 400 | unit | mocked ⇒ 400 validation_failed |
| 33 | Error mapping | RPC unexpected error → 500 (not 200, not swallowed) | unit | mocked unknown code ⇒ 500 internal_error; console.error called |
| 34 | No swallowed errors | Route inspects `error` and `data` | unit | assert: ok() only called when error falsy AND data present |
| 35 | Regression — landlord flows unchanged | Landlord approve still works | DB | 200; row→approved (via RLS policy, not the new RPC); assignments_update_landlord unaffected |
| 36 | Regression — landlord flows unchanged | Landlord revoke still works | DB | 200; row→revoked |
| 37 | Regression — RLS unchanged | property_agent_assignments still has exactly 4 policies | DB | pg_policy count = 4 (no agent-self UPDATE policy added) |
| 38 | Regression — read routes | Agent GET own assignment still works | DB | 200; assignments_select_landlord_or_agent unaffected |
| 39 | Security — WITH CHECK not bypassed | Direct UPDATE by agent (not via RPC) still blocked | DB | agent's typed-client .update() on own row → 0 rows (RLS still landlord-only for UPDATE); confirms no broad policy added |

Tests 1–22 are the core; 23–24 idempotency; 25–34 unit/error-mapping; 35–39 regression boundary. Test 39 is the explicit assertion that **no broad agent UPDATE policy was added** — the defense the directive demands.

### 14.9 Migration and rollback plan (mandated point 7)

**Migration `0116_agent_assignment_transition_rpc.sql`** (§14.2):
- **Additive only.** Creates two functions + grants. Modifies **zero** existing policies, columns, constraints, triggers, or functions.
- **No enum change.** `audit_logs.action` is free text; the function inserts literal `'assignment.accepted'`/`'assignment.rejected'`. The `audit_event_type` enum is **not** extended (and `log_audit_event` is **not** used by these functions).
- **No RLS change.** The four existing policies are untouched (§14.3). No `assignments_update_agent_self` policy is created.
- **Post-condition verification** queries at the end of the migration assert the functions exist and the policy count is still 4. If the assertions return `ok=false`, the migration is mis-applied (the `COMMIT` still runs, but the operator sees the failure in the apply log — a follow-up `select` check in CI can gate this).
- **Idempotent guards:** `CREATE OR REPLACE FUNCTION` (re-runnable); `REVOKE ... IF EXISTS` semantics via `REVOKE` (no-op if already revoked).

**Rollback `0116_rollback.sql`** (§14.2):
- `DROP FUNCTION IF EXISTS public.accept_assignment(uuid); DROP FUNCTION IF EXISTS public.reject_assignment(uuid, text);`
- **No data change.** The functions only added capability. Assignments they transitioned remain in their new state (approved/rejected); their audit rows remain (audit_logs is append-only and is **not** touched).
- **No RLS/policy restoration needed** (none were changed).
- **Forward-fix after rollback:** re-apply `0116`. No data migration required.

**Review of existing RLS/constraints** (mandated point 7): §14.3 documents each existing policy/constraint, confirms it is unchanged, and confirms compatibility. The headline: the design adds an elevated *function* that does its own authorization, rather than widening the *RLS surface*. This is the architecture the directive requires.

### 14.10 Follow-ups (out of scope for this design gate, tracked for separate authorization)

1. **Landlord approve/revoke routes have the same no-op risk.** They use `if (error)`-only checks with the RLS-bound typed client. If a landlord approve races a landlord revoke (or the new agent accept), the loser's `.update(...).eq("status","pending")` matches 0 rows and currently returns a false 200. **Recommended follow-up:** migrate the landlord approve/revoke routes to atomic RPCs (`approve_assignment`/`revoke_assignment`) mirroring §14.2, OR add an app-layer count check. Separate authorization.
2. **Landlord approve/revoke do not write audit rows** (Q5). Address alongside follow-up #1.
3. **Optional DB-level state-machine trigger** on `property_agent_assignments.status` (mirroring `verification_cases_guard_status_transition`, migration `0103`) to block illegal transitions even under direct privileged UPDATE. Hardening, not required for the agent-side fix.
4. **`has_active_assignment` downstream verification:** once agent self-accept produces `approved`, confirm routes gating on `requireActiveAssignment` / `has_active_assignment` behave correctly for a self-accepted (vs landlord-approved) assignment. Expected: identical (an approved assignment is an approved assignment). A focused regression test should cover this.

---

## 15. Final status and approval ask

**Design gate: COMPLETE.** The Chief Engineer's Option B decision is reflected throughout. The six §11 questions are resolved (§13). The final implementation design (§14) covers all eight mandated points: (1) atomic transition + row lock + state validation; (2) DB-enforced identity via `auth.uid()`; (3) complete behavior matrix; (4) atomic audit with valid conventions; (5) SECURITY DEFINER safety; (6) route changes with no false 200 / no swallowed errors / stable mapping; (7) migration + rollback + existing-RLS review; (8) 39-row regression matrix.

**Implementation: COMPLETE (Chief Engineer authorization granted).** See §16 for the implementation report, test evidence, and verification. Migration `0116` applied to the authorized TEST environment only. No PROD changes.

**Approval ask (next):** Chief Engineer final acceptance of the implemented remediation (§16). No merge to `main`; no PROD changes.

---

## 16. Implementation report (Option B — implemented)

*Chief Engineer authorized implementation of §14. This section records what was built, the verification evidence, and the residual follow-ups. Implementation commit pending push at the end of this batch.*

### 16.1 Exact changes delivered

**Migration — `supabase/migrations/0116_agent_assignment_transition_rpc.sql`** (new):
- `public.accept_assignment(p_assignment_id uuid) RETURNS uuid` — SECURITY DEFINER, `SET search_path = 'public','auth'`. Identity via `public.self_profile_id()` (auth.uid → profiles.id); `public.is_account_active()` gate; `SELECT ... FOR UPDATE` lock; explicit `agent_user_id <> v_actor → 42501`; explicit `status <> 'pending' → 55006`; `UPDATE pending→approved` + `approved_at/approved_by=agent`; direct `INSERT INTO audit_logs` (`'assignment.accepted'`, severity `info`, prev/new jsonb); returns the assignment id.
- `public.reject_assignment(p_assignment_id uuid, p_reason text DEFAULT NULL) RETURNS uuid` — same structure; `UPDATE pending→rejected` + `rejection_reason`; reason length bound (500, defense-in-depth); audit `'assignment.rejected'`.
- `GRANT EXECUTE TO authenticated`; `REVOKE FROM PUBLIC, anon`. `service_role` intentionally NOT granted.
- Post-condition verification queries (function exists + SECURITY DEFINER + fixed search_path + RLS policy count still 4).
- All security-sensitive references schema-qualified (`public.<table>`, `public.<function>`). No dynamic SQL. `pg_catalog` built-ins (`now()`, `jsonb_build_object`, operators) resolve via the implicit catalog search.

**Rollback — `supabase/migrations/0116_rollback.sql`** (new): `DROP FUNCTION IF EXISTS` for both. No data change; append-only audit rows preserved; existing RLS untouched. Re-applying `0116` restores the fix with no data migration.

**Route — `src/app/api/v1/agent/assignments/[id]/accept/route.ts`** (rewritten): validates UUID → `requireAccountActive()` → rate limit → `createTypedClient().rpc("accept_assignment", { p_assignment_id })` → `mapAssignmentRpcError(error)` → `ok({ accepted: true, assignment_id: data })` **only** when error falsy AND data present. No client-supplied identity/status. No service-role. No false 200. No swallowed errors.

**Route — `src/app/api/v1/agent/assignments/[id]/reject/route.ts`** (rewritten): same structure; parses optional JSON body `{ reason }` (zod `.trim().max(500)`), passes `p_reason` only when supplied; calls `reject_assignment`; maps errors identically.

**Shared helper — `src/lib/api/assignment-rpc-errors.ts`** (new): `mapAssignmentRpcError(error, correlationId?)` maps by SQLSTATE — `42501`/`P0002` → 404 `not_found` (concealment); `55006` → 409 `conflict` (status extracted from the raise message); `22023` → 400 `validation_failed`; unknown → 500 `internal_error` (logged server-side via `createRequestLogger`, SQLSTATE-only). Never returns 200; never swallows.

**Typed RPC entries — `src/lib/supabase/database.types.ts`** (edited): added `accept_assignment` and `reject_assignment` to the typed RPC map so `supabase.rpc(...)` is type-safe.

**Tests — `src/__tests__/api/api3_agent_assignment_routes.test.ts`** (new, 21 unit tests): auth gating (401/403 before RPC), UUID validation, reason>500 validation, SQLSTATE→HTTP mapping for 42501/P0002/55006/22023/unknown, no-false-success, no-swallowed-error, no-client-identity (asserts RPC args are exactly `{ p_assignment_id }` / `{ p_assignment_id, p_reason }`), success body shape.

**Live-DB validation — `scripts/db/validate_0116_agent_assignment_rpc.py`** (new): applies 0116 to TEST, runs the DB rows of the §14.8 matrix against synthetic fixtures (rolled back for non-concurrency tests), verifies function owner/grants/search_path, verifies rollback, re-applies. 44 DB checks.

### 16.2 Function owner, grants, search-path review (verified live in TEST)

The distinction below matters because `SECURITY DEFINER` functions are executable by `PUBLIC` by default and because, on the Supabase platform, `service_role` is a **member of `postgres`** (the function owner). Migration `0116` therefore does three separate things, which must not be conflated:

1. **Explicit grants/revokes introduced by 0116** (the migration's own `GRANT`/`REVOKE` statements).
2. **Effective privileges observed live in TEST** (`information_schema.routine_privileges`), which include privileges inherited through role membership, not only those granted by 0116.
3. **The inherited `service_role` privilege** — present on *every* `postgres`-owned `SECURITY DEFINER` function in this database, regardless of whether the migration grants it.

#### 16.2.1 Explicit grants/revokes introduced by migration 0116

| Action | accept_assignment | reject_assignment |
|---|---|---|
| `GRANT EXECUTE TO authenticated` | yes | yes |
| `REVOKE ALL FROM PUBLIC` | yes | yes |
| `REVOKE ALL FROM anon` | yes | yes |
| `GRANT EXECUTE TO service_role` | **no** (intentional — service_role already bypasses RLS) | **no** |
| `GRANT EXECUTE TO postgres` | no (not needed — postgres is the owner) | no |

0116 grants `EXECUTE` only to `authenticated` and explicitly revokes `PUBLIC` and `anon`. No `service_role` grant is issued.

#### 16.2.2 Effective privileges observed live in TEST

Querying `information_schema.routine_privileges` for the two functions returns **three** grantees each, not one:

| Grantee | accept_assignment | reject_assignment | Source |
|---|---|---|---|
| `authenticated` | EXECUTE | EXECUTE | explicit grant by 0116 |
| `postgres` | EXECUTE | EXECUTE | implicit as the function owner |
| `service_role` | EXECUTE | EXECUTE | **inherited** — `service_role` is a member of `postgres` |

This is **not** a privilege introduced by 0116 and is **not** a regression. It is the established platform baseline: `service_role <- postgres` membership (verified in `pg_auth_members`) means `service_role` inherits `EXECUTE` on every `postgres`-owned `SECURITY DEFINER` function in the database.

#### 16.2.3 Equivalent pre-existing privilege pattern

The same three-grantee pattern (`authenticated`, `postgres`, `service_role`) is observed on the pre-existing peer functions that 0116 mirrors:

| Function | Migration | authenticated | postgres | service_role |
|---|---|---|---|---|
| `accept_assignment` | 0116 (this batch) | ✓ (explicit) | ✓ (owner) | ✓ (inherited) |
| `reject_assignment` | 0116 (this batch) | ✓ (explicit) | ✓ (owner) | ✓ (inherited) |
| `approve_verification_case_atomic` | 0103 (pre-existing) | ✓ (explicit) | ✓ (owner) | ✓ (inherited) |
| `self_profile_id` | 0012 (pre-existing) | ✓ (explicit) | ✓ (owner) | ✓ (inherited) |

0116's effective privilege surface is therefore **identical** to the established baseline for all `postgres`-owned `SECURITY DEFINER` functions in this database. The migration does not widen the `service_role` surface beyond what already exists for `0103`/`0012`.

#### 16.2.4 Security implications

- `anon` and `PUBLIC` are correctly revoked (verified live) — unauthenticated callers cannot execute the functions.
- `service_role` effective `EXECUTE` is acceptable: `service_role` already bypasses RLS and is the trusted server-side role; it does not need this function but its inherited `EXECUTE` is harmless (the function re-derives identity from `auth.uid()`, which is meaningless for a service-role call, and performs its own ownership check, so a service-role caller that does not set a real agent identity cannot transition any row).
- No function ownership or role membership is changed by 0116 or by this remediation.

| Property | accept_assignment | reject_assignment | Verified |
|---|---|---|---|
| Owner | `postgres` | `postgres` | ✓ (pg_proc.proowner) |
| SECURITY DEFINER | yes (`prosecdef=true`) | yes | ✓ |
| Fixed search_path | `search_path=public,auth` (proconfig) | same | ✓ |
| Explicit `GRANT EXECUTE` to | `authenticated` only | `authenticated` only | ✓ (0116 source) |
| `REVOKE` from `PUBLIC`, `anon` | yes | yes | ✓ |
| Effective `service_role` EXECUTE | yes — **inherited via `service_role <- postgres`**, not granted by 0116 | yes — same | ✓ (routine_privileges + pg_auth_members); equivalent to 0103/0012 baseline |
| Dynamic SQL | none | none | ✓ (no EXECUTE in body) |
| Single-purpose | accepts only assignment id | accepts only assignment id + optional reason | ✓ |

### 16.3 RLS policy comparison — no broad policy added (verified live)

`property_agent_assignments` RLS policy count before `0116` = **4**; after `0116` = **4** (verified via `pg_policy` count in TEST). The four policies are unchanged:
1. `assignments_select_landlord_or_agent` (SELECT) — unchanged
2. `assignments_insert_landlord` (INSERT) — unchanged
3. `assignments_update_landlord` (UPDATE) — unchanged; **no `assignments_update_agent_self` was added**
4. `assignments_delete_admin` (DELETE) — unchanged

Regression test R39 verified live: a direct agent `UPDATE` on own assignment still matches **0 rows** (RLS still landlord-only for UPDATE), proving no broad agent UPDATE policy was added. The agent's transition goes exclusively through the SECURITY DEFINER function (runs as owner, does its own `agent_user_id = self_profile_id()` authorization).

### 16.4 Test evidence

| Suite | Result |
|---|---|
| TypeScript typecheck (`tsc --noEmit`) | ✓ clean (exit 0) |
| ESLint (changed files) | ✓ clean (exit 0) |
| Production build (`npm run build`) | ✓ compiled; both routes in manifest |
| Vitest unit — `api3_agent_assignment_routes.test.ts` | ✓ 25/25 pass (21 original + 4 new C5 defensive-guard tests) |
| Vitest full suite | ✓ 618 pass / 33 skip / 0 fail |
| Live-DB validation (`validate_0116_agent_assignment_rpc.py`) | ✓ 50/50 DB checks pass (44 original + 6 new: 3 barrier-synced concurrency + 3 forced audit-failure) |
| `git diff --check` | ✓ clean |
| Secret scan (all changed/new files) | ✓ 0 credential patterns |
| npm audit | 1 pre-existing moderate (next.js version advisory; not introduced by this batch; no new deps added) |

**Skipped tests (33):** all in `src/__tests__/integration/blocked.test.ts` — pre-existing stubs that document live-env HTTP integration scenarios excluded from Vitest discovery (per `vitest.config.ts`). They are not related to this batch and were skipped before it. Not treated as passing.

**Live-DB matrix rows verified (50 checks):** structural (12: function exists/owner/SECURITY DEFINER/search_path/grants/revokes/RLS-count) + behavioral (R1 accept, R2 reject, R3/R4 cross-agent 42501, R5 landlord 42501, R7/R8 missing P0002, R9–R12 wrong-state 55006, R22 no-audit-on-failure, R39 direct-UPDATE-blocked, R16/R17 **barrier-synced** concurrency one-winner-one-55006 + no-barrier-breakage + exactly-one-audit-row, R19/R20 audit-row correctness, R21 **forced audit-INSERT failure** proving UPDATE rollback + zero committed audit rows + structural) + rollback (1: drops both functions).

**C1 concurrency test design (barrier-synchronized, genuine lock contention):** both workers open independent connections, set `role authenticated` + the jwt claim, then block on a `threading.Barrier(2)`. The barrier releases them simultaneously, so both issue `SELECT...FOR UPDATE` on the same row at the same instant. Postgres serializes row-lock acquisition: one wins (commits UPDATE + audit), the other blocks on the lock, then re-reads the now-`approved` row under Read Committed and raises `55006`. This is genuine `FOR UPDATE` lock contention — not a fixed-sleep stagger that only proves late-arrival observation. Verified live: exactly one `ok`, one `55006`, no barrier breakage, exactly one audit row.

**C2 audit-failure test design (forced runtime failure, guaranteed cleanup):** a test-scoped `BEFORE INSERT` trigger on `audit_logs` raises (`P0001`) only when `NEW.resource_id = <C2 synthetic assignment id>`. The accept RPC's audit INSERT hits the trigger, the function raises, and the savepoint rolls back. Verified live: function raised with a SQLSTATE, assignment status remains `pending` (UPDATE rolled back), zero audit rows committed for the failed transition. The trigger + trigger function are dropped in a `finally` block (autocommit); verified post-run that neither persists. No production function, permanent audit policy, or append-only protection was altered; no existing audit records were deleted or updated.

### 16.5 TEST migration status

Migration `0116_agent_assignment_transition_rpc` is **applied to the authorized TEST environment** (`mmepornkpjfuvsmbzrlg`) and recorded in `supabase_migrations.schema_migrations`. Both functions present; RLS policy count = 4; grants verified. The rollback migration was exercised (functions dropped) and `0116` re-applied, leaving TEST in the applied state.

### 16.6 Unavoidable TEST artifacts (documented)

The concurrency tests (R16/R17) and the audit-failure test (R21) require
`COMMIT` to expose synthetic fixtures to separate connections / to persist the
test-scoped trigger, so their audit rows are committed. `audit_logs` is
append-only (no `DELETE`; no `UPDATE`), and deleting the synthetic
`auth.users` would cascade-set `audit_logs.actor_user_id=NULL` (blocked by the
no-`UPDATE` trigger). Therefore the following **clearly-synthetic,
identifiable** artifacts remain in TEST and cannot be removed automatically.

#### 16.6.1 Per-execution artifact footprint

**Each execution** of `validate_0116_agent_assignment_rpc.py` leaves behind,
in the authorized TEST database:

- **3 synthetic `auth.users`** + **3 `profiles`** (one landlord, one agent,
  one other). Emails match `synth_<8-hex-suffix>_0116@test.invalid` and
  `synth_<role>_<8-hex-suffix>_0116@test.invalid`. Each run uses a fresh
  run-unique 8-hex suffix so re-runs never collide with prior artifacts.
- **2 `audit_logs` rows** for the concurrency-test assignments:
  one `action = 'assignment.accepted'` (from R16) and one
  `action = 'assignment.rejected'` (from R17). Each row's `resource_id` is
  the synthetic concurrency-test assignment id, and `actor_user_id` is the
  synthetic agent profile id.
- Synthetic `properties` (name `'synth 0116'`) and
  `property_agent_assignments` for the concurrency tests are deleted at the
  end of each run (safe to remove). The R21 test-scoped trigger and trigger
  function (`test_0116_audit_fail_*`) are dropped in a `finally` block, so
  **no trigger artifacts persist**.

#### 16.6.2 Accumulation across executions

**Repeated executions accumulate unique synthetic records.** Because each run
uses a fresh run-unique suffix and because append-only `audit_logs` rows
cannot be deleted, every execution adds 3 `auth.users`, 3 `profiles`, and 2
`audit_logs` rows to whatever prior runs already left. For example, after two
executions TEST contains 6 synthetic `auth.users`, 6 `profiles`, and 4
concurrency-test `audit_logs` rows (plus the R21 audit-failure test commits
**zero** audit rows by design — the forced failure rolls back the insert).

#### 16.6.3 How to recognize these artifacts

```sql
-- Synthetic auth.users + profiles from 0116 validation runs:
select id, email from auth.users where email like 'synth_%_0116@test.invalid';
select id, email, account_status from public.profiles
  where email like 'synth_%_0116@test.invalid';

-- Synthetic concurrency-test audit rows:
select action, actor_user_id, resource_id, created_at from public.audit_logs
  where action in ('assignment.accepted','assignment.rejected')
    and actor_user_id in (
      select id from public.profiles
      where email like 'synth_%_0116@test.invalid');
```

#### 16.6.4 Cleanup policy

**No automatic deletion of append-only audit records is permitted.** The
validation script deliberately does **not** attempt to delete or update
`audit_logs` rows (the append-only triggers would reject it, and doing so
would violate the audit immutability guarantee). It also does not delete the
synthetic `auth.users`/`profiles` once they have audit rows referencing them
(the cascade-`SET NULL` is blocked by the no-`UPDATE` trigger).

Any future cleanup of accumulated synthetic artifacts **must be an explicitly
authorized maintenance operation with a separately reviewed procedure** —
e.g. a one-off maintenance script that runs as a role able to bypass the
append-only triggers (or a `TRUNCATE ... RESTART IDENTITY` under controlled
conditions), scoped strictly to the `synth_%_0116@test.invalid` identifiers.
Such a cleanup is **out of scope** for this remediation and has not been
performed.

These artifacts contain no real user data and are identifiable by the
`synth_*_0116` email pattern. They do not affect production.

### 16.7 Known limitations and follow-up defects (out of scope, separate authorization)

1. **Landlord approve/revoke routes have the same `if (error)`-only no-op risk** (Q4/§14.10). They were NOT altered in this batch (per directive: "Do not alter landlord approve/revoke routes"). They still use the RLS-bound typed client with `if (error)`-only checks and no affected-row count. A concurrent landlord-revoke + landlord-approve on the same pending row could currently produce a false 200 for the loser. **Recommended follow-up:** migrate landlord approve/revoke to atomic RPCs mirroring `0116`, or add an app-layer count check. Separate authorization.
2. **Landlord approve/revoke write no audit rows** (Q5). Address alongside follow-up #1.
3. **Optional DB-level status-transition trigger** on `property_agent_assignments.status` (mirroring `verification_cases_guard_status_transition`, migration `0103`) — hardening, not required for the agent-side fix.
4. **`has_active_assignment` downstream regression** for self-accepted (vs landlord-approved) assignments — expected identical (an approved assignment is an approved assignment); a focused regression test should confirm.
5. **npm audit** — 1 pre-existing moderate in `next` (version advisory). Not introduced by this batch; no new dependencies added. Track separately.

### 16.8 PROD statement

**PROD has NOT been changed or certified.** Migration `0116` was applied only to the authorized TEST environment. No connection was made to PROD (the `db_connect.py` safety layer refuses any DSN without the TEST project ref `mmepornkpjfuvsmbzrlg` and refuses PROD markers). No live payment, booking, or real assignment operations were performed. Production readiness is NOT declared.

---

*End of agent assignment accept/reject defect analysis. Investigation + design + implementation complete. Migration 0116 + route rewrites + regression suite delivered and verified in TEST only. No PROD changes. Stopping for Chief Engineer final acceptance.*
