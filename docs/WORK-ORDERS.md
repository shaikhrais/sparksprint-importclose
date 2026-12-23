# Work order register — 2026-12-23
| ID | Status | Evidence / gate |
|---|---|---|
| W01 source contracts & fixtures | LOCAL PASS | 16 datasets, all ten layers; 32 normalized source CSVs, 2 fictional tenants, 15 tests passing; private GitHub repo created with explicit owner approval; W01/W02 uploaded to main (verified 51 file blobs, remote commit 46441fb8cbca90758a8b7fbc4118a51ad02e363d). |
| W02 secure data and role base | LOCAL PASS / STAGING PENDING | 11 additional SQLite/service tests pass; synthetic sessions only; production identity/MFA, deployment, backup restore and Cloudflare staging resource approval separate. |
| W03 secure uploads/staging | LOCAL PASS / PRODUCTION GATES PENDING | 17 ingestion tests; 32 independent CSV uploads staged with roles, hash, duplicate, bounds, quarantine, retries, lease and restart. No real uploads, hosted scanner or provider feed. |
| W04 mapping/extraction | LOCAL CSV PASS / OTHER FORMATS PENDING | 15 mapping tests; 32 uploaded CSVs independently normalized and promoted into separate empty tenants, strict conversion, row errors, versioned approval and lineage, atomic batch / stale review gates. Real source formats, PDF/OCR/XLSX and production access pending. |
| W05 supplier, PO, docs | LOCAL PASS | 14 new tests; deterministic versioned evidence-linked supplier, purchase and core document findings, immutable run history; exception 2, clean 0. Structured metadata only, no real source or PDF checks. |
| W06 quality, logistics, warehouse | LOCAL PASS | 14 new tests, 86 total; versioned evidence-linked quality, freight and warehouse rules; exception 3, clean 0; source timing and physical approvals remain human. Production gates pending. |
| W07 customs, finance | LOCAL PASS | 15 new tests, 101 total; latest declaration/document evidence, duplicate fees, statements, bank payment references and ledger matching; exception 3, clean 0. No customs filing/payment writes; production gates pending. |
| W08 cost, audit | LOCAL PASS | 15 new tests, 116 total; exact cost policy/component provenance, 10-layer snapshot summary, 9 exception candidates and 0 clean; immutable v5 structured output. No final accounting or audit opinion; production gates pending. |
| W09 portal integration | LOCAL API PASS / BROWSER QA PENDING | 7 new tests, 123 total; actual end-to-end synthetic data pipeline, ten layers, customer/admin role and scope, evidence and immutable review annotations. Responsive source implemented; Chromium missing, visual QA pending. Public demo unchanged. |
| W10 privacy/security and QA | OPEN | W09; explicit authorization before real documents. |
| W11 limited client pilot | BLOCKED ON CUSTOMER CONSENT | W10. |
| W12 direct integrations | BLOCKED ON PROVIDER / CUSTOMER AUTHORIZATION | W11, approved commercial terms. |
