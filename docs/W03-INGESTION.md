# W03 — bounded synthetic CSV ingestion (local acceptance)
## Workflow
1. A synthetic session resolves user and tenant membership. Customer admins and assigned analysts can submit a normalized or unknown-layout CSV; supplier/warehouse/finance/customs roles do not upload in W03.
2. Check fixture flag, dataset, basename, MIME and size. Record immutable original bytes and SHA-256 in the private local SQLite QA store, transactionally queue a job. Exact identical bytes per tenant+dataset reuse the upload ID; do not delete duplicate business lines.
3. A trusted local worker claims a queued job with a unique lease and attempt count. UTF-8 CSV staging supports quoted commas, escaped quotes and multiline cells; invalid UTF-8, obvious PDF/ZIP signatures, malformed quotes, duplicate headers, unequal width, empty rows and hard limits reject. Header mapping compares column names against W01 normalized schemas; unknown layouts are marked mapping_needed rather than guessed.
4. Stage raw text cells, logical record ordinal and formula-like cell count; retain source ID/hash. Formula-like strings are treated as text only, never evaluated. Only plain signed numeric cells are excluded from that particular detection heuristic; later safe export sanitation is still required.
5. Status endpoint returns metadata/status only, not raw bytes or cells. Canonical tables are untouched until W04 verifies mapping and validation. Transient failures retry at 1s then 2s; max three attempts. Expired leases are reclaimed, final failure becomes manual review and stale workers cannot commit.
6. Fixture-only access and explicit per-tenant role checks are not production MFA or data handling. The local SQLite database can persist across restart; tests use temporary synthetic storage. Keep local DB files out of Git.

## Limits
256 KiB, 1,000 data records, 80 columns, 4,096 characters/cell, 128 chars/header, CSV only. These limits deliberately restrict pilot testing. The format check is not a security scanner. No PDF/XLSX parser, real CARM format adapter, malware scanner, production network endpoint, encrypted object store, credentials, actual provider connection, or hosted queue included. No customer records are authorized. Review production requirements before exposing intake; later integrate approved open-source PDF/OCR/XLSX parsers and dedicated scan/quarantine infrastructure. The current parser is dependency-free and not represented as a third-party library. Source preservation prevents accidental reimport, but tamper resistance against an administrator requires independently protected storage and logs.

## Local test evidence
All 32 normalized fixture CSVs in two tenant packets independently ingested, all hash-checked and staged; no canonical write. 17 W03 tests validate the parser and workflow with negative, permission, dedup, tamper, retry, stale lease, and restart cases. 26 prior tests also pass (43 total). No customer contact or production change.

## W04 next
Versioned header-to-field mappings with authorized review, exact typed conversions, unknown/null handling, evidence references, per-row errors and atomic promotion into canonical records. Establish customer-supplied/exported layout only after explicit permission; synthetic aliases for local testing. No auto-reconciliation yet.
