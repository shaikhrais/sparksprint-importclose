# W08 — landed cost and audit evidence

Synthetic local engineering only. All cost amounts are recorded/provisional (or reviewed-input estimates), not final inventory valuation, a tax determination, audit opinion or confirmed savings. No live records, external calls or accounting writes.

## Dependencies and output

W04 validated current canonical data; W05 procurement, W06 operations and W07 customs/finance deterministic engines. W08 evaluates all three on the same current dataset snapshot and emits a ten-layer coverage/candidate summary. Prior issue IDs and rule versions are included without duplicating prior finding rows. Any change to a dependency rule version requires a W08 rule-version review/bump. W08's own findings are audit metadata candidates; cost calculation blockers and review reasons are structured separately in `landed_costs`, not hidden when candidate_count is zero.

Local service: `runCostAudit(token,tenant,asOf,now?)` / `getReconciliationRun`. Enabled synthetic admins/analysts only; same group, version, as-of and evidence snapshot reuses immutable report. W08 fingerprints all 16 datasets. Migration v5 adds nullable JSON outputs to immutable run records, inserted atomically with coverage/findings; prior reports keep their previous shape. No HTTP endpoints yet.

## Cost method

- Select latest version by policy ID, require a unique policy for the shipment. Only accepted_units supported; weight/value and ambiguous or absent policy block totals.
- Aggregate recorded accepted quantities across distinct receipt IDs, assume disjoint records. Missing receipts or zero accepted quantities block division and totals.
- For each component, preserve category, source reference, amount, currency, review status and evidence. Recorded exclusions and tax classified recoverable by the supplied policy are excluded, without claiming tax recoverability. Nonrecoverable tax must have its positive declaration component present; missing declaration tax basis blocks calculation.
- Never convert currencies or add included mixed-currency components. Duplicate included category/reference/currency blocks calculation. A PO line linked to more than one shipment blocks allocation; contract lacks allocation shares.
- Reconcile goods invoice line totals, freight actual, latest declaration duty/tax and broker service-fee references. Missing/mismatched source amounts, ambiguous duplicate fee, pending component/policy and upstream candidates or incomplete upstream coverage trigger provisional output. Insurance/other expense evidence is limited to recorded components and status, not independently corroborated.
- Cost state blocked means null total and unit cost. Provisional means a candidate sum of recorded included components, pending verification, not a complete or approved valuation. Reviewed_inputs means available source rows/policy marked approved and no detected blockers/review reasons, not an external audit or final figure.
- Exact BigInt minor units; per-unit amount rounded half-up to integer minor unit (not a full per-line allocation/remainder policy). One SKU/shipment contract only. Reasons, policy version, component disposition, source digests and prior candidate IDs retained.

## Audit checklist

| Code | Review condition |
|---|---|
| AUD-01 | Receipt POD metadata and latest signed-POD document metadata do not agree on present; or recorded arrival of positive shipment lacks receipt record. |
| AUD-02 | Inspection records exist but latest inspection report metadata does not establish present. |
| AUD-03 | Linked current declaration lacks present statement document metadata or a completed in-period same-account/currency/reference posting-to-statement link. |

These are structured evidence checks only. Prior engines cover core documents, supplier certificates, origin and financial discrepancies. No PDF, signatures, actual inspection, regulatory compliance or audit certification performed.

## Independent end-to-end synthetic example

Exception: goods CAD $20,000 + freight $1,850 + duty $980 + insurance $80 + brokerage $200 = $23,110 provisional. Accepted 955 units → $24.20 per accepted unit (rounded). Recorded recoverable-tax policy is unapproved and no tax component is included; no claim of recoverability. The underlying repeated broker fee remains a candidate, not deducted from cost. One W08 audit finding (missing signed POD) plus eight earlier candidates = nine across all ten layers. Clean: CAD $16,560 / 500 = $33.12 per accepted unit, reviewed_inputs, zero candidate findings. The clean fixture's insurance has only approved component metadata, not underlying external proof.

No known recovery totals; candidate amounts can overlap, and discrepancies cannot be counted as revenue or automatically netted against landed cost.

## Limitations and gates

Single-line fixture contract, no split cost allocation, no approved FX/differing minor-unit currency adapter, no historical effective dates, no source document signatures/actual approval identities or expense applicability list. An apparently clean set of records can be incomplete. Global incomplete prior coverage conservatively keeps all shipment calculations provisional. As-of applies to operational arrival/ETA and completed statements, not historical source reconstruction. Cost excludes components according to recorded policy, not independently verified rules; pending policy remains provisional. Production accounting, review workflows, real customers and provider authorizations deferred.

## QA

15 additional tests (116 total) covering independent cost oracle and all ten layers; policy/version; tax treatments; currency and duplicate blocks; missing receipts/zero units/split shipment/absent goods; source mismatches; BigInt and rounding; latest POD/inspection/statement evidence; empty/unauthorized tenant; v4-to-v5 migration preserving run history; approved correction and unrelated module reuse; all 32 independent CSV inputs and source evidence; deterministic IDs and corrupt data rejection. Existing v2 migration test now expects schema v5. All 32 fixture source hashes and contracts verified.
