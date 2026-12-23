# W11.A — synthetic customer and admin handover

All 10 service layers are represented in the local portal and reconciliation engine. Synthetic personas are not real identities. Start the demo locally with Node 24+:

```sh
npm run check
npm run portal -- --empty
```

Open http://127.0.0.1:4173 on that machine. Use the fictional admin and customer personas for tenant A (exception) and B (clean). For an immediate preloaded demonstration, use `npm run portal` instead.

## Demonstration sequence

1. Admin proposes the exact bundled CSV onboarding scope and expiry. Customer reviews and authorizes; admin accepts. Stage only that manifest. Confirm source hashes and counts.
2. Admin reviews mappings, promotes the staged sample, and runs reconciliation for 2026-12-23. Both ten-layer results must be available only to their own tenant. Customer views results; admin can investigate source references.
3. For tenant A, select an exception, create a structured evidence request, switch to its customer, respond with a structured sample option, then switch back to admin and close the request. The request journal records status; the reply is not a raw document or proof that the discrepancy is resolved.
4. Admin previews and approves the review export for the exact report digest. Customer views that approved snapshot and records its receipt. Acknowledgment is not financial acceptance or confirmation of savings.
5. Admin submits a manual dry-run reconciliation job and checks operations and audit history. Dry run must not create another published report. Tenant B cannot access tenant A's requests, exports or report data.
6. Optional separate OCR demo: use controlled generated scans, confirm/correct fields and import verified evidence under the OCR workflow (not the CSV consent workflow). For persistent synthetic practice use `npm run portal -- --persistent`; see [local backup and restore](W10-READINESS.md). Never enter actual customer data.

Expected fixture outcomes from the integrated test:

| Sample | Source datasets | Canonical rows | Candidate discrepancies | Recorded landed cost |
|---|---:|---:|---:|---:|
| Exception A | 16 | 35 | 9 | CAD 23,110 provisional |
| Clean B | 16 | 32 | 0 | CAD 16,560 reviewed-input estimate |

The amounts are illustrative source-recorded costs, not recoveries, payable amounts or guaranteed savings. See [pilot rehearsal](W11-PILOT.md) for scope and acceptance worksheet.

## Operational handover

Run `npm test`, `npm run check`, `npm run staging:rehearsal` and `npm run pilot:rehearsal`. The integrated W11.A API test uses fresh tenants and verifies consent, source staging and promotion, reconciliation, structured evidence request/reply/closure, approved export and receipt, dry-run nonpublication, cross-tenant denial, integrity checks, and denial of real pilot and live connector admission. No visual browser acceptance claimed.

## Real pilot decision: NO-GO

Proposed future scope is one authorized importer, 1–3 shipments and one statement period, with human review, agreed contract and limited read-only exports. Before real data transfer, obtain customer authority and privacy/contract approval, real identity/MFA, approved secure hosting and backup/recovery, source-format/accuracy and browser/accessibility qualification. Actual provider agreements and read-only authorization are separate W12 gates. Establish baseline manual review labor, verify meaningful findings with the importer and agree commercial terms before measuring business value. No real customer has accepted the pilot, and no provider or production connection is configured.

The fixed 12 work orders cover the local implementation and rehearsal. Real rollout cannot proceed until its applicable gates are independently satisfied and authorized. Do not add new parent work orders to the register.
