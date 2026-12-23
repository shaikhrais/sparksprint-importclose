# W06 — quality, logistics and warehouse reconciliation

Local synthetic engineering acceptance only; no deployment or physical inspection.

## Data flow and dependencies

W03 bounded CSV intake → W04 approved mapping/atomic promotion → current canonical records → W06 deterministic rules → immutable evidence-linked run. W05's separate procurement run remains unchanged in behavior. W06 reads purchase orders, shipments, inspections, freight and receipts; source rows remain immutable. W07 and W08 consume the same normalized source contracts.

Use the test-only service `runOperations(token, tenant, asOf, now?)`. The service authorizes enabled synthetic customer admins and analysts only. A matching group/version/as-of/source snapshot reuses the run; a relevant canonical revision creates a new immutable run. `getReconciliationRun` retrieves history in the authorized tenant only. No HTTP routes, production sessions or external writes.

## Rule catalog (operations-1.0.0)

| Rule | Trigger | Evidence / limitations |
|---|---|---|
| QC-01 | Receipt-reported damaged units > 0 | Shipment, receipts and linked PO; nominal damaged units × PO unit price only; distinct receipt IDs assumed disjoint. |
| QC-02 | Reported inspection fail or sampled defect ratio above declared threshold | Inspection plus shipment; exact proportion comparison, no extrapolation, no warranty. |
| QC-03 | Missing inspection on positive shipments, pending/unknown result, zero sample or threshold outside 0–1 | No defect-rate conclusion; review inspection applicability. |
| FRT-01 | Actual freight above quote without recorded approved extra | Same-record difference in original currency only; not a proven credit. |
| FRT-02 | Packed and shipped totals differ | No monetary estimate; verify partial loading and timing. |
| FRT-03 | Positive shipment with no linked freight row | Unknown cost, possibly not yet issued or not applicable. |
| LOG-01 | ETA passed, positive shipment and no recorded arrival on/before selected date | Estimated date, not contractual delivery or a penalty. |
| WH-01 | Available received units below recorded shipped units | Partial receipts, timing or incomplete coverage may explain gap. |
| WH-02 | Available received units above recorded shipped units | Check duplicates, UOM and assignment. |
| WH-03 | Recorded arrival by selected date and no linked receipt | Unknown received quantity, never assumed zero. |

## Acceptance fixture

Exception: ordered/invoiced 1,000; packed/shipped 980; receiving records show 970 received, 15 damaged, 955 accepted. Inspection 1 defect in 50 sampled against declared 5% threshold passes; this does not invalidate later damage. W06 flags:
- QC-01: 15 damaged × CAD $20 = CAD $300 nominal candidate.
- FRT-01: recorded CAD $1,850 actual − $1,500 quote = CAD $350 candidate, no approval recorded.
- WH-01: 980 − 970 = 10 short relative to shipment, no dollar estimate.
- Arrival two calendar days after ETA is not itself an asserted penalty.
Clean: zero findings in all three layers, evaluated available records only.

W05's 20-unit nominal invoice variance is a separate earlier-stage signal; all candidates require human review. Do not total nominal amounts into a recovery or assume no overlap. Audit POD checks are reserved for W08.

## Known limitations

The normalized contract does not have inspection/receipt event timestamps, shipment receipt completion status, true inspection plan/AQL, proof-of-damage files, shipment cost allocation, or charge-level approval documents. `asOf` controls ETA/arrival evaluation, not historical snapshot reconstruction. Receipt IDs are assumed distinct non-overlapping records; actual duplication can require review. Results are candidate_review, not physical certification, safety assurance, claims or accounting changes. Missing fields or sources may create review findings or incomplete/not_evaluated coverage; zero findings cannot establish compliance. Production customer-specific policy, real document verification, approval workflow and production access are deferred.

## QA

14 additional tests (86 total passing): exact independent sample oracle; large-number arithmetic; sample threshold boundaries; missing/unknown inspections and freight; receipts aggregation and excess; arrival/ETA; packing variance; empty tenant; role and tenant isolation; deterministic reuse; W04 correction and unchanged procurement snapshot; history immutability; full independent 32 CSV upload/mapping/promote chain; corrupt data rejection. Fixture hash and contract checks passed for all 32 CSVs. No npm dependencies added.
