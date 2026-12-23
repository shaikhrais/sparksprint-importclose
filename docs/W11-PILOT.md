# W11 — limited customer pilot preparation
Status 2026-12-23: synthetic rehearsal passes; **real client pilot blocked**. No prospects contacted, data requested, live credentials used, pricing committed or production deployed.

## What Spark Sprint is offering

A read-only managed reconciliation pilot for a small/medium Ontario importer: use customer-authorized exports to identify evidence gaps and candidate differences across procurement, quality, freight, customs, receiving, financial records, landed cost and audit evidence. Spark Sprint staff review candidates with the importer; the customer receives an evidence-linked dashboard and a closing review. No guaranteed savings, payment initiation, tax or tariff verdict, customs filings, automatic dispute or ledger writes.

Proposed planning scope only: 1–3 shipments and one completed statement period within a 1–2 week pilot, once prerequisites are satisfied. Select a simple one-PO-line/shipment workflow first; unsupported split allocations and source formats must be excluded or separately qualified. Commercial price, included labor, timing and contractual terms require separate owner/customer agreement; no offer sent.

## Dependencies and real admission

Before transfer or processing of real data, W10's browser/accessibility, identity/MFA, infrastructure, privacy/contract, source qualification and production security/recovery gates require actual evidence and owner approval. Then confirm specific customer authority, scope, expiry, and approved transfer method in writing; complete a separately approved pilot acceptance. The final production release gate also requires actual accepted pilot and provider integration authorization, as applicable; it is not bypassed by rehearsal. Direct provider integrations are **not** a prerequisite for a read-only export pilot and remain W12.

`realPilotAdmission()` is deliberately always denied in this repository. This code uses fictional persona selectors and local fixture-only storage, not production authentication, actual consent or a legal agreement. The rehearsal state machine gates its own bundled fixture workflow; W09's demonstration is still independently accessible for fictional data only.

## Customer onboarding checklist (internal use; blank template)

Complete outside GitHub in an approved secured process. No customer names, signed agreements, files, account IDs or credentials in source control.

| Gate | Required evidence / owner |
|---|---|
| Prospect fit | Importer/controller or operations manager confirms one specific problem and one manageable shipment scope; Spark Sprint owner confirms capacity. |
| Authority | Importer-authorized signatory and contact; written approval to share specified exports and receive reports. Verify authority through approved channel. |
| Defined scope | Tenant, authorized shipment/PO/period, exact dataset list and columns, purpose, read-only permissions, date limit and expiry; exclusions and assumptions. |
| Privacy/contract | Approved processor/controller roles, confidentiality, disclosure, access, location, retention/deletion/holds, breach responsibilities and support terms. Qualified review where needed. |
| Secure intake | Approved staging environment, named users, MFA, least privilege, approved encrypted transfer, scanner and source adapter qualified on non-sensitive representative fixtures. |
| Source mapping | Exact original exports, agreed field names/UOM/currency, declared revision rules and missing-value semantics; explicit human mapping approval. |
| Reconciliation | Run versioned checks; reconcile manual reference sample first; preserve source digests, coverage and correction history. |
| Human review | Importer verifies each candidate and distinguishes missing records, valid exceptions and genuine discrepancies. No automatic recovery/filing/adjustment. |
| Acceptance | Signed or otherwise approved pilot acceptance, findings and scope acknowledged; agree on future subscription/managed scope separately. |
| Close/revoke | Stop processing when authorization expires or is withdrawn; preserve only approved records/holds, revoke access, follow approved return/deletion and backup expiration plan. Customer confirms closeout. |

### Blank authorization worksheet (not a signed contract)

- Importer / authorized representative: [complete in approved secure system]
- Spark Sprint authorized reviewer and role: [complete]
- Purpose / agreed report: [complete]
- Tenant and shipment or PO IDs / period: [complete]
- Authorized source dataset and minimum columns: [complete]
- Read-only export channel / transfer location: [complete]
- Explicitly excluded records and actions: [complete]
- Authorized personnel, expiry/withdrawal route: [complete]
- Agreed privacy/record location/retention/deletion/incident terms and evidence references: [complete]
- Approval dates and references, from both parties: [complete]
- Acceptance criteria, costs and commercial terms: [complete]
- Confirmation: no customs submission, payment or accounting writes; no live connector or provider credentials. This worksheet needs approval and appropriate contract/privacy review; not legal advice.

## Source checklist by stage

Request **only authorized minimum normalized exports**, not full system access. W10 currently accepts bundled synthetic CSVs only; actual customer templates/headers and source provenance must first be qualified. For the full ten-layer synthetic rehearsal all 16 datasets are present; actual pilot should minimize by agreed scope, mark unavailable layers incomplete, and must not assume missing records are zero. Do not request credentials, full bank statements, card data, SINs, unrelated customer data, actual payment instructions or private portal access.

| Source group | Minimum references needed for candidate checks |
|---|---|
| Procurement | Supplier reference, purchase order and line, invoice reference and line, SKU/UOM, quantities and currency/unit price |
| Quality & logistics | Shipment/packing quantities, inspection sample/result, quote/actual freight and approval |
| Documents/receiving | Structured document type/status/version, receipt identifier, received/damaged/accepted quantities and POD status |
| Customs | Authorized declaration reference/version, quantity, origin evidence and recorded duty/tax/amounts; limited account reference only |
| Finance | Completed period balances/postings, broker fee references, corresponding ledger balance and relevant payment reference/amount; no sensitive payment instructions |
| Cost | Approved versioned cost policy and recorded expense component reference/currency/amount/review state |

## Validation and decision

Capture baseline manual processing time per shipment and an independently reviewed set of expected candidate findings before running software. Proposed acceptance targets to agree with customer: complete source lineage on every reported candidate; at least 90% precision and 80% recall for agreed, independently adjudicated candidate classes (define denominators; if too few examples state unknown, don't extrapolate); at least 30% reduction in measured review time on comparable sample work; 100% scope and access compliance; no unexplained serious error or external write. These are proposed targets, not measured savings or commitments.

For precision use true adjudicated candidate issues divided by all reviewed flagged issues; for recall divide true identified issues by independently catalogued in-scope issues. Do not count unknown/unreviewed as true positives. Document coverage and sample size, distinguish nominal values from recoverable amounts and verify customer willingness to pay separately. **Go** only when authorized scope, security, human review, data quality, measurable value and commercial agreement all pass. **No-go** if any gate fails, data scope is unclear, results unreliable, no authorized reviewer, or price cannot support actual labor/tools/privacy obligations.

## Synthetic rehearsal implementation

```sh
npm run pilot:rehearsal
npm run pilot:rehearsal -- exception
npm run pilot:rehearsal -- clean
```

The fixed-mode lifecycle: planned → scope reviewed by fixture admin → mock authorization by importer persona (scope/date/expiry) → stage manifest → approve mapping/promote → reconcile → fixture evidence review → mock importer acceptance → close. Revocation or expired approval prevents more processing. Closure after prior acceptance is permitted; returned summaries cannot mutate the state. No real names or signatures accepted. All source processing runs on a fresh in-memory local portal, never uses the persistent demo or production database. It calls the implemented HTTP APIs, checks staged file digests, canonical source lineage, all four reconciliation reports/ten layers against independent expected codes and cost, traceability, candidate-review state, customer's read-only access and a second tenant's empty workspace. Every candidate is annotated needs_evidence, not adjudicated as a confirmed loss. Lifecycle actors are fictional role simulations; the demo admin performs HTTP review annotations, not independently authenticated real staff or customers. Server closes and temporary DB is destroyed.

| Fixture | Staged / promoted | Groups / layers | Candidates reviewed | Recorded landed cost |
|---|---:|---:|---:|---:|
| Exception | 16 / 16 | 4 / 10 | 9 / 9 annotated | CAD $23,110 provisional |
| Clean | 16 / 16 | 4 / 10 | 0 / 0 | CAD $16,560 reviewed-input estimate |

Evidence: 10 new tests, 144 total passing; unauthorized mode, wrong role/scope, expiry, revocation, dependency ordering, manifest/lineage, acceptance mismatch, snapshot isolation and both end-to-end fixture pilots. All 32 fixture hashes verified. No real pilot accepted. Synthetic acceptance does not prove actual precision, recall, time savings, legal compliance or customer willingness to pay. Production gate remains blocked.
