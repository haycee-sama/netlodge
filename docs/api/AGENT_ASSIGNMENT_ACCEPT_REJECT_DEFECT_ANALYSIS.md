# Agent Assignment Accept/Reject — Defect Analysis and Remediation Proposal

**Programme:** API-3 (post-Batch-3 focused investigation)
**Scope:** Investigation and implementation proposal only. **No source-code, schema, RLS, migration, or database changes are authorized in this batch.**
**Author:** Engineering (automated)
**Date:** 2026-12-02
**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `d06cd771b9c99e71ffa6534009c6059985730de6` (API-3 Batch 3)
**Status:** INVESTIGATION COMPLETE. Proposal documented. **Awaiting Chief Engineer authorization before any implementation.**

---

## Executive summary

The agent assignment **accept** (`POST /api/v1/agent/assignments/[id]/accept`) and **reject** (`POST /api/v1/agent/assignments/[id]/reject`) routes report HTTP 200 success (`{ data: { accepted: true } }` / `{ data: { rejected: true } }`) while **the database row is never modified**. The assignment stays `pending`. The root cause was independently re-verified against the current source and the live TEST database (read-only); it is **not** the same as, and is narrower than, the historical "swallowed audit" diagnosis.

**Confirmed root cause (two compounding defects):**

1. **No agent-self UPDATE RLS policy.** `property_agent_assignments` has exactly one UPDATE policy, `assignments_update_landlord`, whose `USING` and `WITH CHECK` predicates both require `landlord_user_id = self_profile_id() AND owns_property(...)`. There is **no** policy permitting the assigned agent to UPDATE. When an agent calls accept/reject, the route's `.update(...)` runs under the authenticated (anon-key + cookie) client, which is fully RLS-bound. RLS silently filters the target row out of the UPDATE set, PostgREST returns **no error** (zero rows affected is not an error condition), and the route proceeds to return `ok(...)`. The landlord-side counterpart routes (`landlord/agents/[id]/approve` and `/revoke`) use the **identical** code pattern and **work**, because the landlord has an UPDATE policy — proving the asymmetry is solely the missing agent-self UPDATE policy.

2. **The audit-event RPC call always fails, and the failure is swallowed.** Both routes call `log_audit_event` with `p_action = "assignment.accepted"` / `"assignment.rejected"`. These values are **not members of the `audit_event_type` enum** (which has only `assignment.created`, `assignment.approved`, `assignment.revoked`). The RPC raises `invalid input value for enum audit_event_type`, but the routes `await` the RPC without checking its return, so the error is swallowed and **no audit row is ever written** — neither on a real transition (which never happens) nor on the no-op.

**Remediation recommendation:** a **narrow agent-self UPDATE RLS policy** (Option A), paired with a **mandatory app-layer affected-row-count check** and **enum/audit fixes**. This is the least-privilege option, is consistent with the working landlord-side pattern already in production, and avoids introducing a new SECURITY DEFINER RPC. A SECURITY DEFINER `accept_assignment`/`reject_assignment` RPC (Option B) is a valid alternative that additionally gives atomicity + audit in one call, but it is more code surface, a new privilege-escalation surface, and inconsistent with the landlord-side pattern that already works via RLS. See §6 for the full comparison and §7 for the recommended design.

**Nothing is implemented in this batch.** This document is the proposal. Implementation requires separate Chief Engineer authorization (DB migration + source changes + tests).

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

**Recommended remediation: Option A** — a narrow `assignments_update_agent_self` UPDATE policy + two enum values + a mandatory app-layer affected-row count check + service-role audit write. This is the least-privilege, architecturally-consistent fix. Option B (SECURITY DEFINER RPC) is a valid alternative if strict atomicity is required.

**No source, schema, RLS, migration, or database changes were made in this batch.** This document is the investigation and proposal. Stopping for Chief Engineer authorization before any implementation.

---

*End of agent assignment accept/reject defect analysis. Investigation and proposal only — no source-code changes, no schema/RLS/migration/credential changes, no live side-effecting operations. Stopping for Chief Engineer review.*
