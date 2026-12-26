# ImportClose Canada — Spark Sprint Media Inc.
Public engineering repository, **synthetic local and isolated CI QA only**. No production deploy, credentials, real data, external API calls, customs submissions, accounting changes or payment handling.

## Run
Node.js 24+; no npm dependencies or paid services needed for W01.
```sh
npm run fixtures
npm test
npm run check
```
W01 defines 16 normalized source types across ten service layers and two fictional tenants, including separate CSV records and versioned JSON packets. CSVs are normalized test formats, not official CBSA exports. W01 tests the data contract and independent fixture arithmetic; W02 adds an isolated in-memory SQLite foundation, synthetic-session access checks, tenant-scoped source rows and append-only audit events. Production identity/MFA, Cloudflare deployment, provider adapters, OCR, reconciliation and UI are later work orders. Current static demo stays separate.

## Contents
- src/contract.ts: field constraints, enum values, row checks, scoped IDs and cross-record validation
- src/generate.ts: synthetic datasets, source hashes
- src/check.ts: manifest checks
- fixtures/exception and fixtures/clean: 16 separately generated CSVs each; packet/manifest
- fixtures/expected.json: independent expected outcomes, later engine acceptance oracle
- migrations/0001_foundation.sql: isolated SQLite schema, tenant-scoped keys and audit triggers
- src/store.ts: synthetic fixture loader and test-only read service with role checks
- migrations/0002_ingestion.sql: quarantined source bytes, durable leases and staging
- src/csv.ts, src/ingestion.ts: bounded CSV parser, duplicate detection, source hash, staged rows and retryable local queue
- tests: local Node built-in test suite (261 tests after W11.A)
- docs: source-format requirements and work orders

No real customer records should be placed in this repo. Any real pilot requires customer authorization, tested production identity provider, privacy/security review and approved infrastructure.

W03 is a local synthetic CSV staging service only. It does not perform actual malware scanning, expose an upload endpoint or promote uploaded rows to canonical records. W04 handles mapping and typed validation; preserve no real documents in the repository.

W04 implements approved versioned CSV header mappings, exact typed conversion, original-evidence recheck, preview hashes, atomic cross-source promotion, canonical revision and promotion lineage. Real file formats and production authorization remain deferred. See docs/W04-MAPPING.md.

W05 performs supplier, PO/invoice/recorded shipment and structured document evidence reconciliation using immutable tenant-scoped rule runs. Candidate issues contain source lineage and no automatic operational actions. See docs/W05-PROCUREMENT.md.

W06 adds the separate operations reconciliation group for recorded inspection, warehouse damage, freight, ETA and receiving discrepancies. Both groups use shared immutable, tenant-scoped run history. See docs/W06-OPERATIONS.md.

W07 adds customs metadata, duplicate broker fee, pass-through, statement, ledger and payment-reference reconciliation. No legal determinations or accounting writes. See docs/W07-CUSTOMS-FINANCE.md.

W08 calculates explicit blocked/provisional/reviewed-input landed-cost estimates, verifies structured audit evidence and summarizes all ten layers from a shared snapshot. See docs/W08-COST-AUDIT.md.

W09 integrates all ten service layers into the local synthetic customer and admin portal. Run `npm run portal` and open http://127.0.0.1:4173 (local machine only). API tests pass; browser visual QA remains pending. See docs/W09-PORTAL.md.

W10 hardens the local fixture portal, adds opt-in private persistence and backup/restore, and records blocking release gates. `npm run portal -- --persistent` uses synthetic-only private-data; `npm run readiness` intentionally blocks production. See docs/W10-READINESS.md.

W11 prepares a scope/consent-gated synthetic pilot rehearsal and onboarding checklist. Run `npm run pilot:rehearsal` for both fictional fixtures. Real customer admission remains denied. See docs/W11-PILOT.md.

W12 prepares a read-only, fixture-only connector boundary, simulates scoped pagination across five provider families, checks complete source hashes, and sends 16 datasets through the actual W03–W08 pipeline per fictional tenant. Run `npm run connector:rehearsal`. Live credentials, OAuth, network transport and scheduled sync remain blocked. See docs/W12-INTEGRATIONS.md.

W13 prepares and rehearses a bounded fixture-only local staging candidate. Run `npm run staging:rehearsal`; the copied package runs the entire automated suite, both fixture checks, pilot and connector rehearsals, verifies hashes and rejects tampering. No hosted infrastructure, browser acceptance or real access is claimed. See docs/W13-STAGING.md.

W14 exercises a separate mock identity boundary, simulated MFA, tenant-bound sessions, fictional invitation, role restrictions and revocation against the actual fixture data and reconciliation service. Run `npm run identity:rehearsal`. No actual identity provider or production login/UI integration; see docs/W14-IDENTITY.md.

W15 adds controlled sample XLSX and text-PDF extraction using locally available Python packages (see requirements-fixture.txt), source/derivative hash and review verification, original-to-canonical evidence and actual full import/reconciliation rehearsal. Run `npm run document:rehearsal`. No real imports, generic PDF/OCR or hosted parser. See docs/W15-DOCUMENT-IMPORT.md.

W16 uses local Tesseract 5.5.0 with the English model, Pillow, pypdf and ReportLab for controlled image-only PDF and PNG fixture OCR with word rectangles, confidence flags, mandatory simulated field review and actual reconciliation. Run `npm run ocr:rehearsal`. No live OCR or real human approval, arbitrary layouts and real reviewer acceptance pending. See docs/W16-OCR.md.

W17 adds an admin scan verification dashboard with actual normalized source raster, OCR word highlighting, manual confirmation and correction reasons; customers see only their own review status. W17 approved a derivative without automatic canonical import. W18 adds durable review and explicit transactional intake. Browser visual QA is pending. See docs/W17-OCR-REVIEW.md.

W18 adds a local durable, append-only review journal and atomic approved-set intake. Use `npm run portal -- --empty --persistent` in a fresh private fixture store, review all three scans, then **Import verified set & reconcile**. Three actual scan derivatives plus 13 standard fixture sources create the full ten-layer report; preloaded tenants link OCR evidence without duplicate canonical records. Approved reviews, original images, mapping/promotions and publication survive local restart and tested backup/restore. No real customer data, genuine revisions, automatic external imports or hosted deployment. See docs/W18-OCR-INTAKE.md.

W19 adds one controlled revised scan version per sample dataset and tenant. The prior image, review and import remain immutable; a new version requires new field confirmations and reasons. Import only pending approved versions and publish the new ten-layer report atomically. Invoice/receipt corrections append canonical revisions; customs amendments preserve distinct declaration version keys. Customers and admins can view their own read-only report history. No arbitrary replacements or live sources. See docs/W19-OCR-VERSIONS.md.

W20 adds a durable tenant-scoped exception task journal, fictional reviewer queues, versioned review status, elapsed-hour targets and local notification drafts. Changes to published evidence reopen tasks without rewriting reports; absent findings are not confirmed recoveries. No external delivery; see [W20](docs/W20-EXCEPTIONS.md).

W21 adds explicit local approval of customer-facing review snapshots, 10-layer summaries, provisional landed-cost results, source digest/row/revision references, printable HTML, exact evidence JSON and a checksum-verified ZIP. Customer receipts acknowledge receipt only. No external delivery or raw source files. See [W21](docs/W21-REVIEW-EXPORTS.md).

W22 adds durable one-time/recurring local reconciliation jobs, pinned canonical source fingerprints, dry run rollback, sample publication, leases and bounded recovery retries. Default manual mode; run `npm run portal -- --persistent --scheduler` to opt in to the synthetic local worker while it is open. No automated customer release or provider access. See [W22](docs/W22-RECONCILIATION-JOBS.md).

W23 documents the loopback fixture portal API in [OpenAPI JSON](docs/openapi.json) and enforces registry-based route, role and query checks. Generate the contract with `npm run openapi:generate`; read it from `GET /api/openapi.json` while the local portal is open. See [W23](docs/W23-PORTAL-API.md).

W03.A adds controlled fictional customer onboarding and exact CSV source acceptance: [W03.A](docs/W03-A-ONBOARDING.md). Local only; no real consent, live upload or deployment.

W09.A adds a scoped read-only [operations and local recovery view](docs/W09-A-OPERATIONS.md); no production monitoring or inferred backup readiness.

W09.B adds [structured sample evidence requests and replies](docs/W09-B-EVIDENCE.md), without external communication or real source modification.

W08.A adds the [cross-layer and mock connector regression matrix](docs/W08-A-REGRESSION.md).

W10.A completes [local release qualification](docs/W10-A-QUALIFICATION.md); hosted synthetic browser QA passed separately, while production gates remain blocked.

W11.A completes the [synthetic customer/admin handover](docs/W11-A-HANDOVER.md). The original twelve work orders have completed their local scope; real pilot and integration admission remain denied.

## Isolated browser QA

The [synthetic browser workflow](.github/workflows/fixture-browser-qa.yml) runs on a standard public-repository GitHub-hosted runner against its own loopback portal. It uses only generated fixtures, has read-only repository permission, and does not upload artifacts, deploy, connect to providers or access production. Actual run results are available in [GitHub Actions](https://github.com/shaikhrais/sparksprint-importclose/actions); a configured workflow is not evidence of a passing run. Manual accessibility acceptance and all real production gates remain separate. The npm package intentionally retains its private publishing flag.

Verified [hosted synthetic browser and automated QA run 51433705412](https://github.com/shaikhrais/sparksprint-importclose/actions/runs/51433705412) (2026-12-23): 261/261 tests and Chromium desktop/tablet/mobile workflow passed; actual production release, manual visual and assistive technology acceptance still blocked.

### Owner-approved static Pages staging (2026-12-23)

A separate Cloudflare Pages staging project now hosts only the existing portal UI with recorded fictional API responses. Four selectable sample workspaces are not real identities. Direct upload includes only the static HTML, restrictive response headers and robots exclusion; state changes, real file intake, real authentication, report downloads and network API connections remain disabled. Actual browser checks confirmed admin and customer views, 10 layers, both tenant sample totals, three normalized source evidence rows, a sample receipt and rejected mutation. This is not the Node/SQLite runtime, a secure authenticated staging deployment, a production release or a pilot. The existing public demo and Spark Sprint production ERP were not changed. See the W10 evidence in [WORK-ORDERS.md](docs/WORK-ORDERS.md).

Build a fresh synthetic static staging bundle locally using `node qa/build-static-preview.mjs /path/to/new-output-directory`. This captures actual fixture API checkpoints and mock connector test results; the browser replays only allowed bundled source-processing steps in memory. No network access, deployment, customer data, real identity or real provider access occurs during the build. The portal serves an original generated Canadian logistics PNG locally.

W09.C protects the private browser workspace against stale cross-tab cookie context; W09.D adds the [fictional service scope and quote request/receipt](docs/W09-D-PILOT-SCOPE.md) on the Master service dashboard. Customer input, admin-entered sample CAD amounts, and acknowledgements are fixture-only and do not create a real offer, contract, charge or onboarding consent.

W09.E adds a distinct [controlled private fixture mode](docs/W09-E-CONTROLLED-PORTAL.md), invoked with `node src/portal.ts --controlled`. No production admission or provider activation.

W09.F supports [one-time manually processed jobs pinned to current approved fixture intake](docs/W09-F-CONTROLLED-JOBS.md); recurring schedule and automatic worker stay off.
