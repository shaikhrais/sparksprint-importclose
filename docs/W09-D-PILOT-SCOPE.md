# W09.D — private fictional service scope and sample quote

## Business workflow

The existing Master service dashboard has an illustrative labour calculator and ten import service selections, but had no durable handoff from a sample customer's selected scope to the tenant admin. This addition is an actual private loopback HTTP/SQLite workflow using the existing fictional identities, not a public lead form, commercial quote, contract, billing or deployment.

1. On the Master service dashboard the fictional client chooses the import checks, whole monthly shipment volume (0–10,000) and illustrative CAD hourly labour rate (0–1,000). The server validates the same fixed ten service IDs and recalculates the shared intake and per-service assumptions. The customer reviews explicitly and requests a sample scope. Export is still educational/proposed only and cannot create a request.
2. The named tenant admin reads that exact revision and manually enters fictional CAD setup/monthly fees. Empty, negative, fractional minor units, out-of-range values, stale digests and extra fields fail closed. No prices are invented by the system. This action drafts sample fees only; no external recipient, billing, provider or accounting call.
3. The same tenant customer acknowledges **receipt only** of the exact quote digest or withdraws the sample scope. Receipt does not bind anyone to a contract or charge, consent to import, or activate any service. Acknowledged/withdrawn scopes remain immutable; new customer requests append a new revision.
4. Existing controlled CSV onboarding remains separate, still requiring its own approval for the exact bundled source set. No claim that selected services reduce those source requirements. No automatic data intake.

The server stores integer cents (rounded half-up from exact integer monthly minutes × labour rate / 60 for the **illustrative** labour value), not a price based on potential savings. The browser planner assumptions and server table are regression-matched. Operator-entered setup and monthly values are independently bounded to CAD 100,000 each, in integer cents.

## Durability and boundaries

Migration v15 adds an append-only tenant-scoped event journal with a role-checked actor, optimistic revision, exact scope/quote hashes, idempotent request UUID replay and a bounded history. No free text, contact details, source uploads, live user or supplier identity is accepted. Version/hash transitions are recomputed on persistent database reopen and backup validation; historical revisions cannot be updated or deleted. Current membership is checked inside the same SQLite transaction as reading state, accepting a request replay or appending an event and audit record; another fixture database opener cannot revoke access between the permission snapshot and the outcome. Read-only views do not append to the journal or audit; browser workspace context binding from W09.C remains in effect.

New API operations:
- GET /api/pilot-scope (both fictional roles)
- POST /api/pilot-scope/request (customer)
- POST /api/pilot-scope/draft-quote (admin)
- POST /api/pilot-scope/acknowledge (customer)
- POST /api/pilot-scope/withdraw (customer)

The [OpenAPI contract](openapi.json) documented 56 operations at this milestone, including these five. Every new mutation needs explicit confirm=true, exact allowed fields, current version and UUID. Replays with changed content are rejected. Admin/customer UI in actual private local workspace is role-gated; hosted static educational preview explicitly cannot save these requests or fees. No publication is performed.

## Acceptance

Actual HTTP tests cover an interleaved separate SQLite connection committing membership/user revocation before the transaction begins (request, quote draft, acknowledgement, withdrawal, replay and read); all deny without a journal or successful-audit append. A competing writer during the transaction is rejected by SQLite while the authorized quote completes. Existing tests cover validation, negative role and cross-tenant access, unchanged onboarding/publications, stale digests, replay conflict, durable restart and append-only audit. A v14 migration regression preserves prior sample publications and adds an empty new journal. An actual Chromium mobile/desktop journey creates the client request, drafts the exact manual admin quote, acknowledges receipt and opens separate onboarding; second tenant remains empty. Existing browser context, 56 exact API envelopes, all fixture hashes, OCR, backup/recovery, restricted static replay and readiness-blocked regressions remain required. Run the candidate's isolated hosted workflow; code presence is not evidence of a pass.

No real payment, contract, customer data, real marketing contact, provider credentials, hosting, customs submission or production changes. Rollback is a reviewed revert or restore a pre-migration private synthetic backup; no production migration.
