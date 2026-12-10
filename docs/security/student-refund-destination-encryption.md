# Student refund destination encryption

The Student refund flow stores a destination account only against one refund support ticket. It does not create or reuse a standing bank_accounts profile entry.

## Required secret

Set REFUND_DESTINATION_ENCRYPTION_KEY in each deployment environment (local, preview and production) to a separately generated base64-encoded 32-byte key:

    openssl rand -base64 32

Do not commit the generated value, place it in client-side environment variables, or paste it into issues or logs. The API fails closed if the key is absent or not exactly 32 bytes.

## Storage and access

- Account number is verified with Paystack before storage.
- The application encrypts the number using AES-256-GCM with a fresh 96-bit nonce per submission.
- PostgreSQL stores ciphertext, nonce, authentication tag and the last four digits only.
- Authenticated database roles have no direct table privileges. The server verifies that the caller owns a refund-enquiry ticket before using the service role.
- Student GET responses return the verified account name, bank and last four digits only.
- The encryption helper includes authenticated decryption for future finance-side processing. Finance access must be added through a separately permissioned server route and audited; never expose decrypted values to the Student UI.

## Key rotation

Do not replace the key while encrypted rows exist. A rotation must decrypt and re-encrypt every row in a controlled maintenance operation, verify row counts and authentication tags, and retain a tested recovery copy in the organization's secret manager. There is currently no automatic key-rotation worker.

## Refund lifecycle boundary

Creating a refund enquiry does not authorize or execute a money movement. Finance review, captured-payment checks, approval and Paystack refund execution remain separate controlled workflows.