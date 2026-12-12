# NetLodge payout transfer lifecycle

## Safety gate

Payout execution remains disabled by default. The admin execution endpoint requires both:

- `PAYOUTS_ENABLED=true`
- A Paystack TEST secret key (`sk_test_...`)

Do not enable this flag in Production until the Paystack TEST transfer and webhook suite has been run with the actual test integration, finance has reconciled the results, and the release has been explicitly approved.

## Bank-account ownership and verification

1. A landlord or referrer submits a Nigerian bank account number and bank code.
2. The server resolves the account through Paystack and compares the resolved account name with the user's NetLodge profile name.
3. The server creates a Paystack transfer recipient and stores its recipient code in `bank_accounts.verification_reference`.
4. Clients have SELECT-only access to their own bank-account rows. They cannot write `is_verified` or a recipient code.
5. Payout requests must reference a verified bank-account UUID owned by the requester. The database trigger repeats this check so direct RPC calls cannot bypass the API.

The UI only displays a masked account number. Payout requests store the bank-account ID, not a free-form account string.

## Maker-checker and execution

- A requester cannot approve their own payout.
- `finance_admin` is read-only for approval/execution unless explicitly granted the checker permission.
- An authorized checker approves or rejects the request.
- The execution API requires `finance.payouts.approve`; its database preparation RPC is executable only by `service_role`.
- The preparation RPC locks the payout, validates its approved state and verified recipient, and creates a unique Paystack reference for that attempt.
- An in-flight or unknown attempt reuses its existing reference. A new reference is generated only after a definitive failed or reversed attempt.

## Paystack recovery and webhook processing

- A network timeout or duplicate-reference response is treated as ambiguous, not as a safe failure.
- NetLodge verifies the exact transfer reference before changing the payout state.
- Signed `transfer.success`, `transfer.failed` and `transfer.reversed` webhooks are independently verified against Paystack before processing.
- Webhook claims are serialized by event type and reference.
- A successful transfer marks the payout `executed` and posts two balanced ledger lines.
- A later transfer reversal posts two immutable reversing ledger lines, restores the payout to `approved`, and permits a new transfer attempt with a new reference.
- Amount, currency or reference mismatches are held for reconciliation; they do not mark a payout executed.

## Ledger accounts

- Landlord payable: `3000`
- Referrer payable: `4000`
- Payout clearing: `5000`

A successful execution debits the applicable payable account and credits payout clearing. A reversal debits payout clearing and credits the payable account, with each reversal line linked to the original ledger line through `reversal_of_id`. Idempotency keys prevent duplicate ledger postings.

Pending and approved payouts reserve funds through the payout-request status calculation. The execution journal is posted only after Paystack confirms success.

## Required validation before enabling execution

1. Empty-database migration replay.
2. Concurrent maker-checker approval and execution attempts.
3. Same-reference recovery after timeout and duplicate-reference responses.
4. Successful, failed, OTP-required, and reversed Paystack TEST transfers.
5. Duplicate transfer webhook delivery and webhook/cancellation races.
6. Balanced ledger assertions and duplicate/reversal idempotency.
7. Reconciliation review with the finance team.

The database regression suite uses synthetic provider responses. It does not move money and is not a substitute for a real Paystack TEST integration run.
