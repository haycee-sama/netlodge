# NetLodge Phases 4–6 — Security, Database and Paystack Progress

Date: 2026-12-09
Working branch: `feature/agent-delegated-operations`
Pull request: #11
Database target: TEST project `mmepornkpjfuvsmbzrlg` only

## Scope and safety boundary

This work continues after the Agent/property-operations implementation. It does not authorize production database changes, production deployment, PR merge, or live-money movement. Paystack remains TEST-mode only until real provider credentials and end-to-end evidence are deliberately configured.

## Phase 4 — API security audit

### Work started
- Re-checked the latest CI baseline: run #452 completed successfully for the previous head.
- Re-audited Paystack webhook input handling and event processing.
- The webhook now accepts only `charge.success` and `charge.failed` as transaction lifecycle events. Other signed event types are acknowledged as ignored and are not persisted in the financial webhook event ledger.
- Duplicate delivery no longer overwrites the original webhook event's processing result. Previously, a replay could change a successfully processed event to `duplicate`, destroying the original processing outcome.

### Remaining
- Complete route-by-route authorization, active-account, validation, rate-limit, ownership and cross-property isolation audit.
- Execute authenticated HTTP tests against TEST.
- Review service-role usage and ensure each call site independently authorizes its actor.
- Review API contract and generated OpenAPI coverage, including intentionally excluded routes.

## Phase 5 — Database security and integrity

### TEST evidence
- All 87 listed public base tables have RLS enabled.
- FORCE RLS is applied selectively to sensitive audit, finance, maintenance, inspection, complaint, task and delegated-permission tables. This is not to be broadened blindly because trusted workers and service operations have different requirements.
- Among application roles, `postgres` and `service_role` have BYPASSRLS; the custom worker roles inspected do not.
- Supabase security checks currently report:
  - 59 authenticated-executable SECURITY DEFINER functions.
  - Leaked-password protection disabled.
- A live catalog query confirmed the inspected SECURITY DEFINER functions have an explicit `search_path` configuration. This does not prove every function's body is safe.
- The 59-function warning is not a blanket instruction to revoke all authenticated execution. Several functions are user-facing transactional RPCs or RLS helpers and require explicit internal authorization and call-site review before changing grants.

### Remaining
- Classify every flagged SECURITY DEFINER function as user-facing guarded RPC, internal-only function, trigger function or safe helper.
- Revoke only genuinely unnecessary grants, preserve required RPCs, and test role workflows after every change.
- Inspect function bodies for caller identity derivation, permission checks, parameter spoofing, dynamic SQL and object-level authorization.
- Review storage policies, FK index coverage, grants on schemas/sequences, worker privileges, backups and restore evidence.
- Enable leaked-password protection through the Supabase Auth configuration after verifying the correct TEST project setting; do not claim it is enabled yet.

## Phase 6 — Paystack integration and payment safety

### Changes made
- Late-success-after-cancellation handling now independently verifies the transaction with Paystack and checks provider status, exact reference, currency and requested amount against the stored payment attempt before recording the payment as successful for manual refund reconciliation.
- The cancelled booking remains cancelled; this branch does not confirm or resurrect it.
- A late verified payment is marked with reconciliation status `late_payment` and a manual-review note.
- The real Paystack E2E test no longer contains a tautological assertion. It now requires an unpaid transaction's webhook not to be accepted as successful, and checks that neither the booking nor payment attempt is marked successful.

### Remaining
- Add automated route-level tests for invalid signature, unsupported event, duplicate delivery preserving original result, provider verification failure, mismatched reference/currency/amount, late success after cancellation, concurrent duplicate deliveries and retry after transient processing failure.
- Replace the current insert-first webhook claim with a recoverable processing/lease model so a crash after event insertion cannot permanently strand a webhook as an unprocessed duplicate.
- Check and handle errors from every payment, webhook, audit and reconciliation write.
- Run the full TEST Paystack flow with valid `sk_test_*` credentials and authenticated synthetic fixtures. Do not use production keys or real-money transactions.
- Verify refund workflow, reconciliation exceptions and payment status transitions end to end.

## Current completion status

Phases 4–6 are **in progress**, not complete. The webhook hardening changes are source changes on the feature branch; no production deployment has occurred. The latest commits must pass CI, and authenticated HTTP/Paystack TEST integration remains outstanding.
