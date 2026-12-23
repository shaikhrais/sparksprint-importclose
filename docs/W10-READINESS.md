# W10 — local security, recovery and release gates
Reviewed 2026-12-23. Scope: synthetic engineering; production remains blocked.

## Local changes and verification

- The HTTP portal rejects production mode, non-loopback hosts/peers, ambiguous session cookies, arbitrary tenant identity, cross-origin POSTs and external file payloads. Request headers/paths/body/time and connection counts are bounded; 30 login attempts/minute per local process, 120 requests/minute per session, 20 admin action attempts/minute per session, with 429/Retry-After. These are fixed-window local limits, not distributed production rate limiting. Session validity is rechecked after an asynchronous admin request body; logout/revocation cannot authorize a pending write. No bearer tokens or secrets are sent in response bodies. Same-origin CSP, no-store, permissions/referrer/resource restrictions remain.
- Review-state repeats are idempotent. Published report sets now persist as immutable, tenant-scoped records (v7 migration), with foreign keys plus group/as-of validation. All four exact run IDs and publication actor recorded atomically with the publication audit event. A changed selected as-of produces a new publication; no review inheritance between runs. If process fails before publication, previously published report remains; unpublished individual runs can be reused after retry.
- Default portal remains in-memory. Optional local persistent fixture storage in `private-data/portal.sqlite` (git-ignored) on an owner-only POSIX directory/file (0700/0600). Existing unrecognized files are inspected read-only and rejected, not migrated. Only known bundled fixture source bytes/digests and canonical rows are accepted on reopen; sessions are deliberately in-memory and not restored. Local storage is **not encrypted**. Keep persistent fixture data local, never use client data.
- SQLite backup/restore to fresh private folders, no overwrite, integrity and foreign-key checks plus SHA-256 manifest verification. Restore exact previous published reports, reviews, source rows and audit history, but not sessions. Digest protects against accidental corruption, not an attacker who can change both backup and manifest. No production RPO/RTO or offsite backup guarantee.

## Exercise recovery (synthetic only)

```sh
npm run portal -- --persistent
# Stop the local portal to exercise operator recovery without concurrent writes.
node qa/fixture-backup.mjs backup private-data private-data/backup-01
node qa/fixture-backup.mjs restore private-data/backup-01 private-data/restored-01
```

Restore uses a separate new directory; never automatically replace the current store or deploy. Inspect/restored QA via `createPortal(true, 'private-data/restored-01')` on loopback. Backup paths must not contain actual customer records. Backups remain within git-ignored private-data; remove synthetic copies when no longer needed.

## Privacy and recordkeeping design gates

Official sources reviewed 2026-12-23:
- Office of the Privacy Commissioner of Canada, [PIPEDA Fair Information Principle 7 — Safeguards](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_safeguards), modified 2025-08-11. Safeguards should fit the sensitivity of personal information; apply access restrictions, technical/organizational controls and periodic testing where applicable.
- OPC, [Mandatory reporting of breaches of security safeguards](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/privacy-breaches-at-your-business/gd_pb_201810). Establish who controls data, incident escalation, breach recordkeeping and reporting/notification decision process before real information.
- CBSA, [D17-1-21 — Maintenance of Records in Canada by Importers](https://www.cbsa-asfc.gc.ca/publications/dm-md/d17/d17-1-21-eng.html), May 2024. CBSA specifies a minimum six-year importer commercial-goods record period and rules about record location. The importer remains responsible even where CBSA authorizes an agent to maintain records.

These sources inform planning, not a legal determination or certification. Before onboarding, customer and qualified advisors must approve purpose, scope/authority, processor roles, disclosure and security terms, record-location arrangements, necessary fields, retention/hold/deletion and access/export workflow, breach responsibility, and any legal obligations. Do not impose six-year retention on every Spark Sprint copy indiscriminately; map obligations and contract to each data class, including deletion requests/holds and backups. Do not process credentials, payment instructions, unnecessary personal information, or unrestricted portal exports. Use authorized read-only exports and minimize/redact personal identifiers. No application was made to CBSA.

## Required gates before any production/customer records
Machine-readable record: `qa/production-gates.json`; `npm run readiness` intentionally exits 2 until all required evidence is recorded. It never deploys.

1. Desktop/mobile portal visual/interaction, keyboard, accessibility and cross-device QA must pass. Browser executable unavailable locally; stored QA script is pending.
2. Real identity/MFA/invite/revoke, production tenant roles and delegated approval; never expose selectable demo personas in production.
3. Owner-approved isolated staging, production hosting, HTTPS, encryption, secrets, database/storage, backups and monitoring; no production changes without approval.
4. Approved data inventory, privacy/contract, incident process, retention/deletion and data residency/location.
5. Authorized sample formats and scanner/adapter/parser review, human validation of actual documents and reconciliation policies.
6. Independent security assessment, load/retry/outage and restoration drill, audit/log review, support/escalation, recovery targets and rollback.
7. W11 customer consent and pilot acceptance; W12 external provider/customer authorization and terms.

## Test evidence

11 new tests; 134 total passing, plus source contract/hash checks of all 32 fixture CSVs. Persistent restart, backup and restore exact dashboard/reviews, tampered backup/rows/bytes, non-private/symlink or unrelated storage, wrong-group/cross-tenant publication, idempotence, rate limits, large declared/chunked body, duplicate cookie, production-mode denial, revocation during an unfinished request. Frontend syntax passes; browser QA, independent penetration testing and hosted/production acceptance pending. All tests synthetic. No real customer/provider data, purchases, deployments, or contacts.
