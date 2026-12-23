# W09.A — Operations, audit activity and local recovery

## Monitoring

Use the local portal's **Operations and activity** view under either fictional workspace. The read-only `GET /api/operations` response is derived from that session's tenant only.

- Customer: onboarding state, publication count/date, approved report count and selected successful customer-facing milestones.
- Admin: same summary plus bounded sanitized journal, tenant-scoped current ingestion/reconciliation job counts, due jobs, expired leases, schedule state and whether the local automatic worker is opted in.
- No raw source IDs, target IDs, actor IDs, document content, lease tokens, free-form operation names or raw error details. Unrecognized activity is categorized generically for the admin and hidden from the customer. Recent activity is limited to 50 from the latest 250 tenant events; this is an activity view, not the exhaustive underlying append-only audit journal.
- Attention is based on recorded failing/rejected/dead jobs or expired leases only. A clear status is not proof of live service availability, provider health, backup freshness or security. Backup status is deliberately "not inferred". The endpoint performs no mutation, claims no lease and sends no messages.

## Local synthetic recovery runbook

1. Confirm this is only a private fixture workspace; stop the source server/worker orderly before manual backup or restore. Preserve the original directory; never overwrite it.
2. For an existing private local persistent fixture directory, back up to a **new** protected directory: `node qa/fixture-backup.mjs backup <source-dir> <new-backup-dir>`. The command checks fixture storage and creates a SHA-256 verification record. Do not copy real customer files.
3. Restore to a different **new** empty protected directory using `node qa/fixture-backup.mjs restore <backup-dir> <new-restore-dir>`. Reject mismatched hashes, unrecognized storage or existing targets. Verify the restored fixture separately using the application and its storage validator.
4. Check the Operations view in both sample tenants. Compare prior publication, approved reports, onboarding state and job counts. Confirm no cross-tenant data or invented backup readiness.
5. Inspect expired leases and due jobs using the existing admin jobs screen. Use the existing manual tick or separately opted-in local worker for recovery; retain the bounded retry rules. Do not rewrite append-only job history.
6. Re-check health, retain original evidence and compare published report counts. If recovery or hash verification fails, stop and preserve the original. No automatic production restore or external notifications.

## Verification

Three new workflow tests cover scoped/sanitized/bounded read-only projections, empty fixture state, and actual backup/restore with an expired reconciliation lease, bounded retry, unchanged publication and storage verification. A fourth test validates the successful response envelope for both roles. Real hosted health, actual recovery SLA, operational security, browser rendering and customer support acceptance remain blocked under W10/W11. W09.B is next.
