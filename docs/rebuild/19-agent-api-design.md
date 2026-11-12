# 19 — Agent API Design (Phase 5.3)

**Date:** 2026-11-10 (UTC)
**TEST project:** `mmepornkpjfuvsmbzrlg`. **PROD untouched.**

---

## 1. Schema findings

Agent representation and assignment model verified from live TEST DB:

- **agent_profiles**: user_id (1:1 with profiles), professional_title, agency_name, verification_status
- **property_agent_assignments**: property_id, landlord_user_id, agent_user_id, scope (listing_agent/property_manager/full_authorized_manager), status (pending/approved/rejected/expired/revoked), starts_at, expires_at, approved_at/by, revoked_at/by
- **RLS**: assignments_select_landlord_or_agent — agent sees only `agent_user_id = self_profile_id()`. Assignment INSERT/UPDATE restricted to landlord who owns the property.

## 2. Endpoints implemented (9 handlers)

| Method | Path | Authorization |
|---|---|---|
| GET | `/api/v1/agent/profile` | requireAccountActive |
| PATCH | `/api/v1/agent/profile` | requireAccountActive + Zod allowlist |
| GET | `/api/v1/agent/overview` | requirePermission(agent.assignments.read_own) |
| GET | `/api/v1/agent/assignments` | requirePermission(agent.assignments.read_own) + pagination + status filter |
| GET | `/api/v1/agent/assignments/[id]` | requireAccountActive + RLS (agent_user_id = self) |
| GET | `/api/v1/agent/properties` | requirePermission(agent.properties.read_assigned) |
| GET | `/api/v1/agent/properties/[id]` | requireActiveAssignment(propertyId) |
| GET | `/api/v1/agent/properties/[id]/units` | requireActiveAssignment(propertyId) + pagination |
| GET | `/api/v1/agent/properties/[id]/units/[unitId]` | requireActiveAssignment(propertyId) + unit-to-property check |
| GET | `/api/v1/agent/account` | requireAccountActive |

## 3. Authorization model

- **Identity**: session-derived via `requireAuth → self_profile_id()`. Never trusts body-supplied IDs.
- **Assignment enforcement**: `requireActiveAssignment(propertyId)` calls `has_active_assignment(profileId, propertyId)` which checks status='approved' AND starts_at ≤ today AND (expires_at IS NULL OR expires_at ≥ today).
- **Cross-property**: agent assigned to Property A gets 403/404 for Property B — no global agent access.
- **Expired/revoked**: `has_active_assignment` returns false → 403.
- **Unit access**: filtered by `property_id` AND `unit_id` (cross-property unit access → 404).
- **IDOR**: assignment detail filtered by `agent_user_id = self_profile_id()` → another agent's assignment → 404.
- **No service-role**: all reads use the user-scoped typed client.

## 4. HTTP integration test results (21/0)

Real HTTP tests with Next.js dev server + Supabase auth:
- Unauthenticated → 401; non-agent → 403; suspended → 403; agent → 200.
- Assignments: agent sees own (2), cannot see another agent's (404).
- Properties: agent sees only active-assigned property; expired assignment → denied.
- Units: agent accesses own property's units; cross-property unit → 404.
- Mass-assignment: PATCH with no body → 400.

## 5. Full regression (247 passed / 0 failed)

| Suite | Result |
|---|---|
| schema_test | 39 / 0 |
| security_test | 33 / 0 |
| audit_probe | 7 / 0 |
| remediation_test | 23 / 0 |
| post_remediation_audit | 36 / 0 |
| api_authorization_test | 13 / 0 |
| http-student-api | 17 / 0 |
| favourites-concurrency | 6 / 0 |
| rate-limit | 7 / 0 |
| http-landlord-api | 20 / 0 |
| http-landlord-images | 17 / 0 |
| http-unit-images | 15 / 0 |
| http-agent-api (new) | 21 / 0 |
| **Total** | **247 / 0** |

39+33+7+23+36+13+17+6+7+20+17+15+21 = **247**. Typecheck clean. 30 migrations.

## 6. Remaining risks
- 🟡 Public website `property-server.ts` not migrated (Milestone 1C).
- ✅ Agent API: complete and tested.
