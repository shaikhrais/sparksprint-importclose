# W17 — Sample document verification dashboard

## Workflow and boundary

Run `npm run portal` on the local machine. Select **Admin · Northline Imports** or **Admin · Maple Harbour**, open **Document verification**, and extract a commercial invoice, warehouse receipt or customs accounting document. The server generates the tenant's controlled W16 sample and runs actual local OCR; the dashboard displays the exact normalized PNG that was hashed in the OCR receipt. PDF samples are one-page controlled embedded rasters, not generic PDF rendering. The original source SHA-256 and normalized image SHA-256 are available to the admin.

The selected field's word rectangles are blue; other low-confidence fields are amber and missing evidence is red. OCR text remains unchanged in the evidence. The proposed value is editable, field selection highlights evidence, any change clears confirmation, and the reviewer must check every field against the image. Low-confidence and corrected values require a nonblank reason (at least eight characters). Missing source evidence cannot be invented. Use **Request replacement scan** with a reason when the scan is unreadable. There is no upload or replacement generation endpoint.

**Approve verified sample** re-runs OCR, checks the same tenant, source, image and review digest, requires every explicit field confirmation, validates typed fields and produces the W16 derivative, mapping and approval digest. The authorized fictional portal actor is recorded alongside the fixture reviewer. The sample approval is final, identical replay is idempotent and conflicting replay rejected. Customer mode shows only its own document statuses and counts, not source images, values, reasons or approval contents.

## API
- GET /api/ocr/queue — own fictional tenant status only.
- POST /api/ocr/prepare — admin; fixed dataset only.
- GET /api/ocr/document and /api/ocr/image — admin; dataset plus exact review digest, current tenant.
- POST /api/ocr/review — admin; all field decisions and exact digest; bounded JSON.
- POST /api/ocr/return — admin; digest and explicit replacement reason.

Existing loopback session, same-origin POST, rate and payload controls apply. Image responses are no-store from an allowlisted same-origin route. No actual customer files, no external calls and no answer key or automatic field confirmations in the frontend.

## Limitations and next work
The per-portal queue and approval are deliberately **in memory** and reset on process restart, even if the earlier reconciliation workspace uses persistent storage. The fixture review only marks a derivative ready for a separate import; it does not stage, update canonical records, publish reports, submit customs information or alter payments. W18 should design durable transactional reviewed-document intake, lineage and revision/replacement handling before a controlled import. W14 actual identity/MFA is still not integrated. No real reviewer authority or accuracy qualification is claimed; prior local fixture checks do not qualify arbitrary scans. Browser/assistive-technology acceptance remains pending until an actual Chromium runtime is available; do not treat source-level or API tests as visual acceptance.

W18 supersedes the in-memory portal queue and pending intake described above; see docs/W18-OCR-INTAKE.md. The W17 pure unit adapter remains in memory.
