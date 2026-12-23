# W07 — customs and financial reconciliation

Local synthetic acceptance only. No regulatory determination, customs filing, duty/tax assessment, bank access, accounting adjustment, payment initiation or verified recovery.

## Dependencies and service

W04 typed canonical promotion and W05/W06 shared immutable run mechanism. The separate `customs_finance` group uses `customs-finance-1.0.0`, with latest canonical revisions of shipments, customs, documents, statements, postings, broker lines, ledger and payments. Use `runCustomsFinance(token, tenant, asOf, now?)` and `getReconciliationRun` via the local fixture service. Only enabled synthetic customer admins/analysts may run or read results. Matching dataset/version/date snapshots reuse an immutable run; changes to relevant evidence create a new run without changing the old one or unrelated groups.

## Candidate rules

| Code | Check | Boundaries |
|---|---|---|
| CUS-01 | Latest declaration origin evidence plus latest document metadata | Missing/unknown/mixed evidence; no determination of origin or preference eligibility. |
| CUS-02 | Positive shipment with recorded arrival lacks linked declaration | Applicability and timing unknown. |
| CUS-03 | Declared quantity differs from shipment; multiple linked declaration IDs | No assumption of equivalent declaration UOM, split/line allocation or import liability. |
| CUS-04 | Latest structured CAD document metadata missing/unknown/conflicting | No source PDF or original document review. |
| FIN-01 | Recorded statement closing differs from one exact account/currency/period-end ledger balance | Signed difference only, not a recovery; report whether statement arithmetic matches. |
| FIN-02 | Repeated broker fee reference in same declaration and currency including a service fee | Nominal repeat amount only for identical service-fee amounts; installments may be legitimate. Mixed kind/amount -> no nominal. |
| FIN-03 | Statement opening + available signed in-period postings != recorded close | Missing/duplicate postings may explain discrepancy. |
| FIN-04 | Absent or non-unique ledger balance for exact scope | No assumed zero or arbitrary selection. |
| FIN-05 | Payment postings vs payment records grouped by exact account, currency, reference and finished statement period | Missing evidence marked unknown; split transactions aggregate by distinct record IDs. Cross-period timing may differ. |
| FIN-06 | Recorded broker duty/tax pass-through differs from latest declaration or missing; broker currency differs | May be direct payment, partial invoicing or amended declaration; no FX assumption. |
| FIN-07 | Same-account/currency CAD reference charge postings vs recorded duty + tax | Only finished non-overlapping periods; no assumption about amendment credits or payment route. |
| FIN-08 | Posting date outside its linked statement period | Exclude from statement arithmetic, review original dates. |
| FIN-09 | Overlapping completed statements in same account and currency | Withhold cross-statement ledger/payment/charge comparisons for overlapping periods. |
| FIN-10 | Payment or ledger record has no matching completed statement | Coverage gap, not a missing payment claim. |

All findings use tenant-scoped deterministic IDs, source IDs/rows/digests, candidate_review and exact integer minor-unit arithmetic. Latest declared document and CAD version selected per business ID. Reconciliation writes immutable local findings only, never changes source rows.

## Independent synthetic acceptance

Exception fixture:
- Current declaration: 980 units, recorded duty CAD $980, tax CAD $1,029; origin evidence missing (CUS-01).
- Statement opening $0, charges $980 + $1,029 + $300, payment −$2,009, credit −$500. Computed and stated closing both −CAD $200. Exact account/currency/period-end ledger closing CAD $0: FIN-01 signed statement minus ledger = −CAD $200. It is a balance reconciliation difference, not a cash recovery.
- Broker repeated fee reference twice for CAD $200 per line: FIN-02 nominal repeat candidate CAD $200, subject to verification. Duty and tax pass-through match recorded declaration. Payment reference matches CAD $2,009.
- Exactly three W07 candidate findings. Clean fixture has zero findings and evaluated available records in both layers.
- Do not sum the ledger difference and repeated fee into a recovery.

## Limitations and production gates

No live CARM, bank, ERP, broker or government feed. Normalized fixtures are not official exports. Current declaration and document versions lack historical effective dates; statement as-of limits evaluation to completed periods and payment dates, not historical reconstruction of declaration or broker versions. No tariff/HS code, declared-value calculation, exchange rates, tax recovery policy, legal origin rule, declaration-line/UOM mapping, payment remittance allocations, reversal linkage, authoritative transaction coverage or source document signatures. Distinct record IDs may still be duplicates. Reference/amount matching is not proof of settlement; missing positive pass-through or posting records may be expected under actual arrangements. The system does not determine a legal obligation, amount due, savings or refund. All candidates need human source and policy verification. Customer-specific controls, production access and broker authorization remain separate.

## QA evidence

15 additional tests (101 total): exception/clean oracle; version selection; quantity scope; missing evidence; duplicate/mixed fees; pass-through; signed balances/out-of-period posting; ledger ambiguity; exact/split payment reference; CAD charges; period overlap/as-of; BigInt precision; empty tenant, auth and run-group idempotence; W04 correction/history immutable; independent 32 CSV end-to-end; corrupted canonical data and tenant IDs. All 32 fixture source hashes and contracts verified. No added runtime dependencies.
