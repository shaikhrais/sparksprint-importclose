# W19 — Versioned synthetic document replacement and re-reconciliation

## Workflow
Run the existing local portal (optionally --persistent). In **Document verification**, extract and verify the original commercial invoice, warehouse receipt and customs declaration. Import the approved set. On a finalized version-1 document, enter an amendment/replacement reason and click **Generate revised sample**. A controlled version-2 image is generated, hashed and OCR-extracted; no user file or value is accepted as source. Each field must be manually reviewed again, including the existing OCR confidence and correction reason rules. The historical original remains readable to the admin but is never edited or reapproved after replacement.

A rejected version-1 document can also be replaced before the initial import; the rejected scan stays in the journal, but only its approved successor is eligible for intake. A verified-but-not-imported version 1 can be superseded for the same reason. There is a strict maximum of two document versions per dataset and tenant. Version 2 cannot be replaced again in this controlled fixture.

Click **Import verified set & reconcile** when every current document is either verified or already imported. Only newly approved derivatives are staged and promoted. Old canonical invoice and receipt records are preserved as revision 1 and changed values become revision 2 when a prior row exists. A customs amendment is a separate declaration business-version key; existing rules select the highest declaration version. If no earlier canonical row existed, the first admitted business row has canonical revision 1 even when its source was document version 2. No identity keys or genuine customer records may be invented.

## Persistence and audit
Migration 9 copies the v8 document, review and import journals into digest-scoped tables, preserving every existing byte/digest and relationship. Version 2 references the immutable finalized version-1 parent and records the reason. SQL triggers prohibit edits/deletion and verify parent, tenant, approved source and promotion relationships. Persistent store admission verifies only the bounded exact fixture versions plus original/normalized images, approval, derivative, canonical source links and published report scope. Strict verification recomputes the controlled scans and actual OCR. Reopening and backup/restore fail closed on a changed source or mismatched validated runtime.

Publication, new upload/mapping versions, canonical revisions, OCR import links and report publication linkage are in one outer transaction. A failed publication link rolls all intake writes back, leaving the final approval available for retry. Successful replay reuses the last batch. Existing reports remain immutable. Selecting an archived report is read-only; reviews of findings are allowed only on the current publication. Admins can read authorized historical evidence; customers never receive original source images or field-level admin controls. The report history list exposes the latest 50 own-tenant publication summaries, and each selected publication has its own stored reports.

## API additions
- POST /api/ocr/replace: exact dataset, parent review digest, reason; server-owned version-2 sample only. Active original review must be finalized; duplicate identical request reuses version 2. Stale writes, cross-tenant access and a third version are rejected.
- GET /api/ocr/history?dataset=...: admin-only own-tenant version/digest list; existing document/image GET routes allow authorized historical digest reads.
- GET /api/publications and GET /api/publication?id=...: read-only own-tenant snapshot metadata and report sets.
- POST /api/ocr/import: same body as W18; now only pending approved current versions are imported, with atomic re-reconciliation.

## Independent acceptance observations
Exception fixture v1 has 9 candidate findings. After all three deterministic amendments (invoice quantity 980 instead of 1000, received quantity 980 and accepted 965 instead of 970/955, CAD business version 2), the engine reports 7 candidates. The invoice-quantity and receiving-shortage candidates are no longer present in the new report; the historic report still has them. Separate structured origin/POD evidence is still missing and goods cost-component amount requires review; no claim of recovery or corrected customs/accounting balances.

Clean fixture with a rejected original invoice and a first admitted amended invoice of 505 units generates the two quantity review candidates. A later receipt amendment (499 received, one damaged, 498 accepted) correctly adds receiving, quality and audit candidates, while only that document is imported. All ten service layers are recalculated. These are deterministic synthetic outcomes, not commercial findings.

## Limits / next
No arbitrary uploaded revisions, no production identity or hosting, no external APIs, no automated customs filings, payments or accounting changes, and no verified human or live OCR accuracy. Browser acceptance remains blocked until Chromium can run. W20 should extend the release candidate's controlled exception/notification queue and reviewer assignment with explicit authorization and no outbound sends.
