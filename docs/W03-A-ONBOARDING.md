# W03.A — controlled sample onboarding and intake

W03 remains one of the original twelve parent work orders. This synthetic subtask integrates the existing W03/W04 intake and W09 portal with the W11 consent rehearsal.

## Exact sample flow

1. Admin proposes a seven-day scope for the own-tenant bundled manifest: 16 normalized CSVs, exact required columns, expected row counts, file SHA-256 values, fixed purpose and fixture date. No arbitrary name, credential, upload, provider, or source location can be submitted.
2. Customer reviews the requirements and explicitly confirms the same scope digest and current version.
3. Admin confirms acceptance of the authorized digest. An expired, revoked, wrong-role, wrong-tenant, stale, or changed scope fails closed.
4. Admin stages the approved bundled sample CSVs through the existing intake service, with own-tenant scoped ingestion jobs. Source hashes, stored bytes, filenames, row counts and ingestion success must match. Receipt and stage writes are atomic; preloaded matching sources are reused.
5. Customer views the append-only receipt history and can revoke future controlled intake. A new proposal and new consent are required after revocation or expiry. Previously created synthetic evidence is retained; revocation is not an actual retention/deletion workflow.

The controlled path is CSV-only; existing OCR imports block it rather than silently widen source scope. The original independent fixture demonstration, OCR workflow and reconciliation remain available as separate synthetic rehearsals. This is not production authorization, a real consent mechanism, live source intake, or evidence that the underlying demo is ready for actual customer data.

## Verification

- Six onboarding workflow/storage tests cover the two personas/tenants, exact consent/stale requests, expiry/revocation, transactional failure rollback, preloaded evidence reuse, backup/restore and v12→v13 migration.
- W23 OpenAPI registry now includes six onboarding routes, and success envelopes are checked in an additional contract test. All writes use same-origin session and exact keys; no live admission route.
- Portal source adds customer/admin onboarding view with source requirements, consent/acceptance actions and redacted event history.
- Independent browser rendering remains pending where Chromium is unavailable. Real hosted identity, privacy/contract review, secure customer-approved transfer and live source validation remain blocked under W10/W11/W12.

Run `npm test`, `npm run check`, `npm run staging:rehearsal`. The next planned local task is W09.A, not a new parent work order.
