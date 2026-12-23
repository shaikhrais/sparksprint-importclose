# W09 — local customer/admin portal integration

## Run locally

Node.js 24+; no npm runtime dependencies, no paid APIs.

```sh
npm run portal
# visit http://127.0.0.1:4173
npm run portal -- --empty   # optional fresh sample workflow
```

The server binds only to 127.0.0.1 and checks loopback peer and exact Host. It uses an in-memory SQLite database; the four persona options are explicitly fictional and selectable by the operator. Default startup preloads **both fictional tenants via the actual W03 ingestion + W04 mapping/promotion + W05–W08 reconciliation services**, not the direct canonical fixture seed. In empty mode, choose admin, stage 16 bundled sample files, approve mappings and promote, then reconcile. The dashboard reads the four published reports after checking prior candidate IDs and totals against the W08 rollup. It shows the ten service layers, issue queue, source metadata and landed costs. The customer view is read-only. The admin view adds source workflow, exact normalized source record retrieval and append-only review progress. Repeat operations reuse existing verified fixture data/runs; a changed as-of date produces a new report set and does not inherit the previous run reviews.

The existing public demo and production ERP are unchanged. The same user-selected Made in Canada medallion is included as a small resized WebP asset (original remains outside this repo). No real upload UI or external URL.

## Persona scope and routes

Two customer and two separate fictional delegated-admin accounts, each scoped to exactly one fictional tenant. The sample delegated admins have customer_admin membership so W04's existing approval requirement is respected; the HTTP API further restricts processing/review controls to admin-mode personas. This is **not** production authentication or an authorization design for real Spark employees. Random opaque HttpOnly SameSite=Strict cookies, one-hour expiry; membership rechecked; persona switch/logout revokes previous session. Exact same-origin POSTs, bounded JSON, strict allowed fields, no client-supplied tenant ID, restrictive CSP and fixed local static file allowlist.

| Method / route | Role | Purpose |
|---|---|---|
| POST /api/session | local sample operator | Select one fixed persona; never accepts credentials or arbitrary tenant |
| POST /api/logout | active sample | Revoke session |
| GET /api/dashboard | customer/admin | Published report set and review status in session tenant; admin source status only |
| POST /api/stage | admin | Server reads and checks exact bundled fixture CSV files, stages through W03 |
| POST /api/promote | admin | Strict mappings, previews and atomic promotion through W04 |
| POST /api/reconcile | admin | Run all four groups, publish consistent rollup |
| GET /api/evidence?run_id=...&issue_id=... | admin | Current published finding only; exact normalized revision and SHA scoped to session tenant |
| POST /api/review | admin | Fixed states needs_evidence, reviewed, reopened; no free text or external action |

Review events (schema v6) append to a tenant/run/issue-scoped table with immutable triggers and audit event in same transaction. A review is a workflow annotation, never a verified claim or altered reconciliation result. No source bytes are returned to the browser; source normalized rows available only to the scoped admin. Prior run records and migration v5 outputs remain unchanged. At W09 report publication and sessions were in-memory. W10 adds opt-in local fixture persistence and recovery; sessions still reset. No production persistence/retention, external access or user identity provider; see W10-READINESS.md.

## Verification

123/123 local automated tests, including seven new HTTP/API tests: real W03/W04 source pipeline for 32 sample CSVs, empty-to-report dependency ordering, idempotent reprocessing, tenant/role isolation, exact evidence, append-only review and unchanged findings, session switching/logout/disabled membership, origin/host and static file checks, rejected non-fixture fields. All 32 fixture hashes and contracts pass. Frontend JS syntax checked and asset served locally. Responsive CSS implemented, but desktop/mobile visual and browser-interaction verification **blocked**: the installed Chromium launcher has no browser executable, and Playwright's cache is empty. Optional `node qa/portal-browser.mjs` provides scripted full desktop/mobile workflow once an existing local Playwright/Chromium installation is available; set CHROMIUM_PATH if needed. No new browser installation attempted. Do not mark visual/production acceptance complete on API results alone.

Production readiness W10 must validate actual browser views, accessibility, session/auth/MFA, persistence/backup/restore, rate limits, privacy, security and hosting; W11 requires customer consent and W12 provider authorization. No live systems changed.

W13: keyboard/accessibility source controls, logout and browser test harness improved. Real Chromium launch attempted again, missing executable remains a blocker; see W13-STAGING.md.
