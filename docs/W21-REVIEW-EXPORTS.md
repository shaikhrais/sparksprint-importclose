# W21 — Customer-facing review reports and downloadable evidence packages
## Workflow
1. Publish a ten-layer sample reconciliation (W05–W19) with the associated exception queue (W20).
2. Admin opens **Review reports** and inspects the exact redacted customer preview. The preview approval SHA-256 binds publication, output bytes and precise exception event versions (internal refs are not exported).
3. Admin explicitly approves a release. The server checks the latest publication and recomputes the preview token in the insertion transaction; a stale publication or review task version fails closed. Repeating an identical current release returns its existing ID. The release can still contain open findings; approval authorizes only the sample report's availability, not finding validity, customs filing, payment or accounting actions.
4. Customer sees only released snapshots in this view. Previous dashboard reports remain as before, and customers can view/download only their own tenant's immutable releases. A later document intake or review changes the live preview without altering the historical export. An old release is labeled historical if publication or captured task versions differ.
5. Customer may acknowledge receiving a specific immutable snapshot with its verified digest. This is not an acceptance of findings, work, liability, costs or a signed contract. Admin sees whether receipt is acknowledged. Neither approval nor receipt sends a message.

## Package contents / redaction
- Printable standalone HTML report: summary, 10 layers, candidate titles/statuses/recommended checks, nominal amounts where present (not confirmed losses), estimated landed cost and source digest manifest.
- Exact evidence JSON (schema v1): publication, rule versions and input snapshot digests, coverage notes/counts, redacted findings and source references (dataset, SHA-256, normalized row position, revision), source digest/count manifest and selected provisional landed-cost fields including shipment/SKU business references. No observed raw values, source record keys, source IDs, row body hashes, raw CSV/canonical records, original scans, bank/customs record payloads, staff/user IDs, assignments, internal events, draft messages, credentials or other tenant data.
- Deterministic stored ZIP: report.html, evidence.json, checksums.sha256. The two file hashes can be checked offline; evidence.json is byte-for-byte the individual JSON download. Standard uncompressed ZIP, tested with Python zipfile independently. Checksums support integrity checks, not cryptographic signatures or certification. Use private approved channels only if real exports are authorized later.

The evidence comes from the immutable scoped report runs; all referenced canonical historical revisions and report snapshot digests are checked against the local synthetic store, along with captured finding digests and queue event versions. Migration v11 creates append-only release/receipt tables; no old publication is automatically released. Stored bytes and refs must reconstruct exactly from the historical approved source data. Backup/restore preserves the package byte-for-byte and fails on detected integrity mismatch. HTML strings are escaped; downloads use same-origin authenticated GET, exact filenames, attachment, no-store and no executable script. No external data or paid services.

## Local API
- GET /api/review-exports — latest 50 own-tenant release summaries, current/historical and receipt state.
- GET /api/review-exports/preview — admin-only current draft; preview SHA and publication ID; no draft if not yet reconciled.
- POST /api/review-exports/release — admin-only exact publication_id and approval_sha256, current preview only.
- GET /api/review-exports/item?id=... — own-tenant immutable release detail.
- GET /api/review-exports/download?id=...&format=html|json|zip — own-tenant attachment.
- POST /api/review-exports/ack — customer-only exact export_id and snapshot_sha256; one idempotent receipt per fixture tenant/release.

## Limits and verification
Fixture personas and data only, not actual customer approval or authority. No public demo/production change, no mail, external transfer, provider call, or real financial activity. Real export data classification, redaction policy, downloadable-document review, access policy, watermarking/retention/revocation, independent security assessment and actual customer agreement remain to be qualified. Visual browser acceptance remains blocked by missing Chromium executable. Next W22: controlled local reconciliation job scheduling, dry-run queue/run history and retry controls.
