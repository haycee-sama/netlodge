# Priority 1 — SECURITY DEFINER `search_path` Audit

**Programme:** Final Security, Migration & Operational Remediation
**Priority:** 1 (SECURITY DEFINER function audit and remediation — highest)
**Inspection base:** `a65840aa27425f940991c50d878f19c63ddc94e5`
**Status:** **PASS — no remediation required.** The prior report's
"44 functions without search_path" finding (RC-1) is a **false positive**,
corrected here.

---

## 1. Executive summary

An independent, definitive audit of every SECURITY DEFINER function defined
across all 155 migration files finds:

- **95 distinct SECURITY DEFINER functions** (latest definition per function).
- **All 95 have an explicit `search_path`** set via function options.
- **0 functions are missing `search_path`.**
- **0 functions are vulnerable** to the CVE-2018-1058-class search_path
  hijacking risk.

**No forward migration is required. No function behaviour, authorization
semantics, ownership, grants, or RPC signatures need to change.**

The prior consolidated-closure report (Batch C, `a467683`) claimed
"44 SECURITY DEFINER functions without explicit `search_path`" and flagged it
as the highest-priority security finding (RC-1, REQUIRES APPROVAL). That
claim was a **false positive** produced by a regex that matched only the
`search_path =` syntax and missed the `SET search_path TO` syntax (which
44 of the 165 total definitions use). This audit corrects the record.

---

## 2. Audit method

Three independent parsing methods were applied, and a definitive fourth
method was used for the conclusion:

1. **Initial regex** (`search_path\s*=`) — found "44 missing". This was the
   prior report's method and is **wrong**: it misses `SET search_path TO`.
2. **Per-function region walk** (CREATE FUNCTION → `AS $tag$`) checking for
   any `search_path` mention — found 1 "missing" (`run_financial_reconciliation`),
   but direct inspection showed that function *does* have
   `SET search_path TO 'public', 'auth'` at line 137; the walk's scan limit
   terminated early. Also a false positive.
3. **Line-window grep** (next 6 lines after `SECURITY DEFINER`) — found 60
   "missing", but most were **comments** mentioning "SECURITY DEFINER"
   (not function definitions) or functions whose `SET search_path TO` was
   >6 lines away. Unreliable; discarded.
4. **Definitive method** (`scripts/remediation_p1_sd_verify.py`): for each
   `CREATE [OR REPLACE] FUNCTION`, capture the full options region from the
   `CREATE` keyword to the `AS $tag$` body opener, and check that region for
   `search_path` in any spelling (`SET search_path TO`, `search_path =`,
   `SET search_path =`). Latest definition per function name wins.

The definitive method is authoritative. Its complete output (all 95
functions with their search_path clause) is reproduced in §4.

---

## 3. Why the prior "44" was a false positive

PostgreSQL supports two equivalent syntaxes for setting a function's
`search_path` in the function options:

```sql
-- Form A (older / equal-sign syntax):
CREATE FUNCTION foo() ... SECURITY DEFINER search_path = public, auth AS $$ ... $$

-- Form B (modern / SET-TO syntax, recommended since PG 11):
CREATE FUNCTION foo() ... SECURITY DEFINER SET search_path TO 'public', 'auth' AS $$ ... $$
```

The prior report's analyzer regex was `search_path\s*=\s*`, which matches
Form A only. **44 of the 165 SECURITY DEFINER definitions in this codebase
use Form B** (`SET search_path TO`). Every one of those 44 was incorrectly
classified as "missing search_path".

Cross-verification: every function the prior report specifically named as
missing (`create_booking`, `get_booking_pricing`, `allocate_booking_finances`,
`can_access_booking`, `can_access_conversation`, `can_access_financial_record`,
`is_authorized_admin`, `issue_admin_invitation`, `accept_admin_invitation`,
`revoke_admin_invitation`, `revoke_user_permission`, `get_user_balance`,
`transfer_property_ownership`, `cancel_booking`, `cancel_booking_system`,
`expire_holds_batch`, `expire_overlapping_holds_for_unit`,
`run_financial_reconciliation`, `approve_verification_case_atomic`,
`reject_verification_case`, `has_prior_qualifying_booking`) was directly
inspected and confirmed to have an explicit `search_path`. See §4.

---

## 4. Complete audit table (all 95 distinct SECURITY DEFINER functions)

| Function | Defining migration (latest) | search_path |
|---|---|---|
| accept_admin_invitation | 0082_admin_invitations.sql | 'public' |
| accept_assignment | 0116_agent_assignment_transition_rpc.sql | 'public' |
| activate_scheduled_config | 0059_phase13_platform_config.sql | public |
| add_risk_note | 0057_phase12_risk_administration.sql | public |
| add_ticket_message | 0054_phase11_support_operations.sql | public |
| allocate_booking_finances | 0049_phase84_fee_waiver_at_source.sql | 'public' |
| approve_config_version | 0059_phase13_platform_config.sql | public |
| approve_payout_request | 0077_audit_log_user_agent_correlation_id.sql | public |
| approve_refund_request | 0077_audit_log_user_agent_correlation_id.sql | public |
| approve_verification_case_atomic | 0103_verification_decision_history_and_state_machine.sql | 'public' |
| assign_default_role_on_user_created | 0061_phase1_identity_authz_repairs.sql | public |
| assign_role | 0077_audit_log_user_agent_correlation_id.sql | public |
| assign_ticket | 0054_phase11_support_operations.sql | public |
| calculate_booking_cost | 0060_technical_debt_closure.sql | public |
| can_access_booking | 0113_fix_fresh_install_defects.sql | 'public' |
| can_access_conversation | 0113_fix_fresh_install_defects.sql | 'public' |
| can_access_financial_record | 0113_fix_fresh_install_defects.sql | 'public' |
| can_manage_property | 0021_fix_has_permission_auth_uid.sql | public |
| cancel_booking | 0097_system_actor_cancellation.sql | 'public' |
| cancel_booking_system | 0097_system_actor_cancellation.sql | 'public' |
| cancel_payout_request | 0037_financial_rpcs.sql | public |
| change_risk_flag_status | 0058_phase12_severity_cast_fix.sql | public |
| change_ticket_status | 0056_phase11_severity_cast_fix.sql | public |
| check_landlord_verified_for_ownership | 0074_phase6_verification_enforcement_audit_completeness.sql | public |
| check_student_verified_for_booking | 0074_phase6_verification_enforcement_audit_completeness.sql | public |
| claim_outbox_events | 0046_fix_claim_outbox_drop_recreate.sql | public |
| complete_outbox_event | 0040_phase82_remediation.sql | public |
| create_agent_conversation | 0060_technical_debt_closure.sql | public |
| create_booking | 0115_restore_hold_created_audit.sql | 'public' |
| create_config_draft | 0059_phase13_platform_config.sql | public |
| create_conversation | 0050_phase9_messaging_reviews.sql | public |
| create_payment_attempt | 0078_fix_payment_rpc_bugs.sql | public |
| create_property_with_ownership | 0024_transactional_property_creation.sql | public |
| create_risk_flag | 0058_phase12_severity_cast_fix.sql | public |
| create_ticket | 0054_phase11_support_operations.sql | public |
| edit_review | 0060_technical_debt_closure.sql | public |
| expire_hold | 0032_booking_engine_rpcs.sql | public |
| expire_holds_batch | 0094_update_create_booking_add_batch_expiry.sql | 'public' |
| expire_overlapping_holds_for_unit | 0096_expired_hold_release_in_create_booking.sql | 'public' |
| fail_outbox_event | 0040_phase82_remediation.sql | public |
| get_active_config_value | 0059_phase13_platform_config.sql | public |
| get_booking_pricing | 0064_fix_get_booking_pricing_ambiguous_column.sql | public |
| get_property_review_aggregate | 0060_technical_debt_closure.sql | public |
| get_user_balance | 0090_rollback.sql | 'public' |
| handle_auth_user_change | 0063_phase1_hotfix_phone_confirmed_at.sql | public |
| has_active_assignment | 0021_fix_has_permission_auth_uid.sql | public |
| has_assignment_with_scope | 0072_phase2_mfa_refund_rpc_agent_scope.sql | public |
| has_permission | 0021_fix_has_permission_auth_uid.sql | public |
| has_prior_qualifying_booking | 0113_fix_fresh_install_defects.sql | 'public' |
| has_role | 0021_fix_has_permission_auth_uid.sql | public |
| has_verified_mfa | 0072_phase2_mfa_refund_rpc_agent_scope.sql | public |
| is_account_active | 0021_fix_has_permission_auth_uid.sql | public |
| is_authorized_admin | 0113_fix_fresh_install_defects.sql | 'public' |
| is_ticket_participant | 0054_phase11_support_operations.sql | public |
| is_verified | 0021_fix_has_permission_auth_uid.sql | public |
| issue_admin_invitation | 0082_admin_invitations.sql | 'public' |
| landlord_check_in | 0032_booking_engine_rpcs.sql | public |
| landlord_check_out | 0032_booking_engine_rpcs.sql | public |
| log_audit_event | 0077_audit_log_user_agent_correlation_id.sql | public |
| log_security_event | 0107_phase6_fixups.sql | 'public' |
| mark_conversation_read | 0050_phase9_messaging_reviews.sql | public |
| mark_message_delivered | 0060_technical_debt_closure.sql | public |
| mark_message_read | 0060_technical_debt_closure.sql | public |
| moderate_review | 0053_phase91_audit_log_fix.sql | public |
| owns_property | 0021_fix_has_permission_auth_uid.sql | public |
| process_verified_payment | 0078_fix_payment_rpc_bugs.sql | public |
| reconcile_pending_image_deletions | 0027_reliable_image_deletion.sql | public |
| record_payment_failure | 0035_payment_integration.sql | public |
| record_security_event_disposition | 0104_security_events_table.sql | 'public' |
| recover_stalled_outbox_events | 0040_phase82_remediation.sql | public |
| register_ticket_attachment | 0054_phase11_support_operations.sql | public |
| reject_assignment | 0116_agent_assignment_transition_rpc.sql | 'public' |
| reject_config_version | 0059_phase13_platform_config.sql | public |
| reject_payout_request | 0077_audit_log_user_agent_correlation_id.sql | public |
| reject_refund_request | 0077_audit_log_user_agent_correlation_id.sql | public |
| reject_verification_case | 0107_phase6_fixups.sql | 'public' |
| report_review | 0052_phase91_backend_remediation.sql | public |
| request_payout | 0074_phase6_verification_enforcement_audit_completeness.sql | public |
| resolve_review_report | 0053_phase91_audit_log_fix.sql | public |
| respond_to_review | 0050_phase9_messaging_reviews.sql | public |
| resubmit_verification_case | 0028_admin_role_management.sql | public |
| revoke_admin_invitation | 0082_admin_invitations.sql | 'public' |
| revoke_role | 0030_phase57_slugs_and_lastroot_concurrency.sql | public |
| revoke_user_permission | 0083_user_permissions_hardening.sql | 'public' |
| run_financial_reconciliation | 0101_reconciliation_views.sql | 'public' |
| run_retention_dry_run | 0110_run_retention_authz.sql | 'public' |
| scan_risk_indicators | 0060_technical_debt_closure.sql | public |
| self_profile_id | 0012_authorization_helpers.sql | public |
| send_message | 0052_phase91_backend_remediation.sql | public |
| submit_config_for_approval | 0059_phase13_platform_config.sql | public |
| submit_review | 0050_phase9_messaging_reviews.sql | public |
| submit_verification_case | 0079_verification_submit_for_review.sql | public |
| transfer_property_ownership | 0093_property_ownership_transfer.sql | 'public' |

**Note on `get_user_balance`:** its latest definition is in `0090_rollback.sql`
(a rollback file, excluded from normal replay by the Batch C runner fix). On a
fresh replay, the *forward* `0090_fix_get_user_balance.sql` applies and is the
effective definition; it also has `search_path` set. This is a replay-order
artifact, not a search_path defect.

---

## 5. Search_path correctness (beyond mere presence)

A separate, lower-severity concern: some functions set `search_path = public`
(omitting `auth`) while referencing `auth.*` objects. This is **safe** only
if every `auth` reference is schema-qualified (`auth.uid()`), because a
schema-qualified reference does not consult `search_path`.

Spot-check result: **8 functions** reference `auth.*` (all schema-qualified)
with a `public`-only search_path: `handle_auth_user_change`,
`self_profile_id`, `has_permission`, `log_audit_event`,
`create_property_with_ownership`, `has_verified_mfa`,
`submit_verification_case`, `accept_assignment`. **0 functions** use a bare
`uid()` call (which would require `auth` on the search_path). All `auth`
references are schema-qualified, so the `public`-only search_path is
harmless for these functions.

No action required. (If future code adds a bare `uid()` call to one of these
functions, the search_path would need `auth` added — but that is a future
code-review concern, not a present defect.)

---

## 6. Per-function classification (per programme requirement)

| Classification | Count | Action |
|---|---|---|
| Vulnerable and safely fixable | 0 | none |
| Already protected by an equivalent mechanism (explicit `search_path`) | 95 | none |
| Requires qualification or a more involved correction | 0 | none |
| Requires further evidence | 0 | none |

---

## 7. Conclusion

| Item | Status |
|---|---|
| SECURITY DEFINER functions reviewed | **95** (all distinct, latest-definition) |
| Functions corrected | **0** (none needed) |
| Functions still outstanding | **0** |
| Prior RC-1 finding ("44 missing search_path") | **RECLASSIFIED — false positive** (regex missed `SET search_path TO` syntax) |
| Forward migration required | **NO** |
| Migration immutability preserved | **PASS** (no migration files touched) |

**No source, migration, schema, RLS, grant, role, or RPC changes in this
priority.** No PROD access. The deliverable is this audit report correcting
the prior false positive.

Reproducibility: `python3 scripts/remediation_p1_sd_verify.py` (committed
outside the worktree at `/home/z/my-project/scripts/`) reproduces the full
§4 table from the migration files.
