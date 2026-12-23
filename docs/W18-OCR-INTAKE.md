# W18 — Durable approved-document intake and reconciliation

## Run the complete sample workflow
Run `npm run portal -- --empty --persistent` in a fresh private local fixture store. Select the fictional admin, choose Document verification, extract an invoice, receipt and customs accounting document, manually confirm every field against the hashed image, and supply reasons where needed. Approval records the W16 checked derivative and doesn't alter existing business records. Click **Import verified set & reconcile** only after all three are verified.

- Fresh tenant: the three actual reviewed derivatives replace the ordinary fixture CSVs for those datasets; the other 13 bundled sources complete the required packet. The three scanned documents become the canonical source evidence.
- Preloaded tenant: the three reviewed derivatives are ingested as additional evidence. The existing identical rows remain revision 1, and promotion links record unchanged dispositions; the same reconciliation snapshot is reused. Do not claim new recovery or findings simply because another evidence source was added.
- A partially staged ordinary workflow must complete before supplemental import. Any unreviewed or replacement-requested document blocks import. A wrong but syntactically valid value is rejected by the synthetic fixture admission check; there is no answer key exposed to the user.
- The new POST /api/ocr/import accepts only an as-of date and uses the current authorized admin and its three immutable approved documents. It does not accept files, credentials, source IDs or arbitrary import rows.

## Transaction and lineage
Migration 8 adds the append-only OCR document, final review, and import link journals. The original generated scan bytes, exact normalized image, OCR receipt, reviewer/actor, reason, derivative bytes, approval digest, scoped import links and audit events are persisted in SQLite. Ordinary local runs are in-memory SQLite; --persistent uses the existing private fixture storage. Sessions remain intentionally ephemeral.

The intake transaction surrounds actual W03 scoped upload/lease processing, W04 mapping, atomic promotion, all three OCR linkage records, W05–W08 report computation and W09 publication. Shared service transactions use nested savepoints. A failure anywhere rolls back the entire intake and publication, without deleting already final reviews. Identical replay reuses the completed batch, not a second upload or canonical revision. Changing the report date after an import uses the ordinary reconciliation action. An admin's reconciliation evidence response includes linked scan digests, batch and disposition where available; customer mode only shows its own status.

Persistent admission/backup validation permits only bundled original CSVs or an exactly linked approved OCR derivative for each tenant/dataset. It recomputes the known generated sample, image and OCR receipt/approval in strict mode; a changed OCR runtime may require a separate migration/qualification and fails closed here. Stored canonical rows must match the exact fixture packet. Backup and restore use the existing local private storage policy, not production-grade encryption or signing.

## Qualification
Both fixture paths use true Tesseract and the actual reconciliation engine (exception 9 candidates, clean 0, ten layers). The tests inject a failure at report publication and verify rollback of all intake tables, with approved reviews retained, check no cross-tenant job processing, independent lineage and arithmetic, replay, restart and backup/restore, corruption rejection and replacement blocking. Sample checks use an independent fixture oracle to simulate a reviewer, not actual human review.

The workflow is still synthetic only. The original/template set and final review cannot be changed; replacement uploads, arbitrary customer documents, correction/revision workflows, real reviewer identity, browser/accessibility acceptance and production hosting are not enabled. Never enter real customer data. No customs filing, accounting/payment writes, external feeds or paid services. W19 should implement a versioned evidence replacement and review/revision workflow in an isolated fixture environment before admitting new source versions.

W19 supersedes the W18 fixed-version limitation using one controlled synthetic amendment per dataset; see docs/W19-OCR-VERSIONS.md.
