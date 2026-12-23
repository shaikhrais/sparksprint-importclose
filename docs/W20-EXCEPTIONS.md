# W20 — Local exception work management

## Workflow
Each newly published ten-layer report creates one task per candidate issue ID. Five fictional reviewer queues (procurement, operations, finance, customs, audit) are selected by service layer; administrators can reassign tasks within the selected tenant. These are queue labels, not individual authenticated reviewer accounts. No real names, addresses or external recipients are collected. Customers see their tenant's candidate titles, layers, priorities and review states only.

A high-priority task has a demo target of 24 elapsed hours; other tasks have 72 elapsed hours. Open → in review → needs evidence or reviewed; a reviewed task can be reopened to in review. These states track work, not confirmed errors, claim eligibility, recovery, customs clearance or accounting approval. A separate legacy finding annotation remains unchanged. Task state is never written back to immutable findings or canonical data.

The append-only event journal binds each task version to its immutable report publication and source finding digest. Matching evidence carries forward review progress and the due target. Changed findings or reappearing issues reopen with a fresh target and the existing reviewer queue. Issues missing from the new report are marked **not in current report**, never resolved or recovered. Publication and exception synchronization are atomic, including when part of OCR intake. Identical publication requests do not duplicate work. Existing v9 stores initialize only the latest publication per tenant; historical reports are not rewritten.

## API and controls
- GET /api/exceptions: own-tenant queue; admin additionally receives fictional reviewer roster, due targets and latest 100 local notification drafts.
- GET /api/exceptions/history?issue_id=...: admin-only latest 200 append-only events.
- POST /api/exceptions/assign: issue_id, expected_version, reviewer_id.
- POST /api/exceptions/state: issue_id, expected_version, state.
- POST /api/exceptions/reminders: empty JSON; creates local overdue drafts once per issue, target and reviewer. No scheduled job or external send.
- POST /api/exceptions/ack: notification_id; records an idempotent local acknowledgment, never delivery.
All writes require active scoped admin fixture sessions, same-origin requests, bounded exact JSON shapes and version checks. Customer and cross-tenant mutations are denied. No free-text input is collected. Assignment, changed evidence and needs-evidence event drafts are generated transactionally; historical drafts never imply delivery.

## Evidence and remaining limits
Migration v10, local portal controls, synthetic reviewer assignment, state transition and stale version rejection, changed/unchanged/absent/reappearing report findings, OCR transaction rollback including queue, restart/backup/restore, and local draft deduplication and scope verified by automated tests. Browser QA remains pending until Chromium runs. W20 has no scheduled reminder dispatch, actual reviewer login/authority, provider integration, real customer data or production deployment. W10 release gates continue to block a live pilot. Next: W21 customer-facing approved review summary and evidence export, with scope and redaction checks.
