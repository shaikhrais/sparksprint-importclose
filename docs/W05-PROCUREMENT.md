# W05 — procurement reconciliation, local synthetic QA
## Implemented
Version procurement-1.0.0 evaluates latest canonical revisions from five datasets and stores immutable run results keyed by tenant, version, explicit as-of date and input snapshot fingerprint. Its input lineage includes dataset, stable row key, revision, source ID, source-row ordinal, source SHA-256 and canonical-body hash. Findings include tenant-scoped deterministic issue ID, rule code, severity, observed values, original source reference, next human action and candidate-review status. A same-input retry returns the previous run. Changed canonical revisions or as-of date produce new runs; historical findings remain readable. Only the fixture tenant's customer admin or assigned analyst can run/read these checks. No original evidence, money, order, customs entry, or external system is altered.

| Rule | Meaning |
|---|---|
| SUP-01 | Missing/unknown/expired supplier certificate tracking evidence; explicitly a customer/fixture policy check, not a legal declaration. Expiry date inclusive. |
| SUP-02 | Supplier tracking shows present but one or more linked shipment certificate metadata sets is missing or incomplete. |
| PO-01 | Total available invoice units exceed recorded shipment units for same PO line. Nominal excess × contractual PO unit price only when currencies match; not proven liability or recovery. |
| PO-02 | Billed quantity exceeds PO quantity; may overlap PO-01, not additive. |
| PO-03 | Same-currency invoice unit price differs from PO; signed nominal price difference × invoice quantity. No automatic price approval. |
| PO-04 | Invoice and PO currencies differ; no inferred FX conversion. |
| PO-05 | Invoice exists but linked shipment evidence unavailable; never assume shipment quantity zero. |
| PO-06 | Positive recorded shipment but no linked invoice line; not proof invoice missing from actual business. |
| PO-07 | Recorded shipped units exceed PO; ordinary partial shipments below ordered qty do not themselves trigger a discrepancy. |
| DOC-01/02/03 | Latest structured commercial invoice, packing list and bill-of-lading metadata respectively absent, unknown, missing or mixed for positive recorded shipments. Actual file content not inspected. |

## Illustrative fixture outcome
Exception: 1,000 ordered and invoiced units, 980 recorded shipped = 20-unit discrepancy. PO CAD 20.00 per unit → CAD 400.00 nominal quantity exposure pending confirmation. Missing certificate tracking is the second candidate. Clean fixture reconciles with zero W05 candidates; that means no discrepancy detected on available sample records, not comprehensive approval. Later QC, freight, customs, warehouse, finance and audit issues remain future work. Results must not be added across overlapping rules or currencies.

## Acceptance
14 new tests, 72 combined tests. Full W03/W04 ingestion/promotion from 32 independent CSVs and W05 engine returns 2 expected findings in exception tenant, 0 in clean tenant; original canonical rows unchanged. Negative and edge cases: partial shipment aggregation, currency mismatch, signed prices, large integer totals, empty input, actual missing evidence vs zero, document versions/mixed evidence, supplier expiry, cross-tenant/role authorization, idempotent runs, changed revision, corrupt canonical block, append-only results and stable issue identity. Local SQLite seeded and uploaded fixtures only.

## Limitations
No actual CARM, customs legal assessment, supplier license determination, OCR, PDF validation, invoice external integration, real customer data, delivery/physical quality verification, source completeness assertion, automatic approval, claim preparation, payment action or production hosting. Source SHA references preserve lineage but W05 does not rerun file-content checks on seeded sources; W04 rechecks uploaded bytes on preview/promotion. Coverage is assessed only on available latest structured records. W06 quality/logistics/warehouse, W07 customs/financial, W08 cost/audit, W09 integrated UI. Production identity, deployment, backup, access, review and data authorization remain separate gates.
