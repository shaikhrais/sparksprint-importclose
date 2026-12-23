# Work order register — 2026-12-23
| ID | Status | Evidence / gate |
|---|---|---|
| W01 source contracts & fixtures | LOCAL PASS | 16 datasets, all ten layers; 32 normalized source CSVs, 2 fictional tenants, 15 tests passing; repo remote creation unavailable through connector and CLI not authenticated. |
| W02 secure data and role base | LOCAL PASS / STAGING PENDING | 11 additional SQLite/service tests pass; synthetic sessions only; production identity/MFA, deployment, backup restore and Cloudflare staging resource approval separate. |
| W03 secure uploads/staging | OPEN | W02 local foundation then quarantine, size and MIME limits, safe parser, idempotent file hash and durable queue. |
| W04 mapping/extraction | OPEN | Requires W03; genuine authorized source formats not yet supplied. |
| W05 supplier, PO, docs | OPEN | W04; pure versioned checks. |
| W06 quality, logistics, warehouse | OPEN | W05; physical approvals remain human. |
| W07 customs, finance | OPEN | W04/W05; no customs filing/payment writes. |
| W08 cost, audit | OPEN | W06/W07; policy/version provenance. |
| W09 portal integration | OPEN | W08; preserve public demo. |
| W10 privacy/security and QA | OPEN | W09; explicit authorization before real documents. |
| W11 limited client pilot | BLOCKED ON CUSTOMER CONSENT | W10. |
| W12 direct integrations | BLOCKED ON PROVIDER / CUSTOMER AUTHORIZATION | W11, approved commercial terms. |
