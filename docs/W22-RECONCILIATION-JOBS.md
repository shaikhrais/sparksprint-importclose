# W22 — Local reconciliation scheduling and retry controls

## Workflow
Admin-only **Reconciliation jobs** queues an explicit one-time dry run or sample publication. The system pins the exact latest canonical row revisions, source fingerprints and body hashes at enqueue, with a tenant-scoped request UUID. Identical retries preserve the original job; a changed request with the same ID fails. No new upload, OCR approval, source promotion, external API, customs filing, payment, accounting change, message or customer report release is performed by the worker.

A dry run invokes the real four rule groups, ten layers, sample publication and exception synchronization in an isolated savepoint, then rolls back all those writes (including rule runs, publications, exceptions and audit entries). Only the job result count remains. Sample publication executes all rule groups, exception events and successful attempt event atomically; existing identical reports can be reused. Older dates cannot supersede a newer sample dashboard. Any canonical source change after capture requires a new job, not silent use of different data. Missing promoted data is terminal until a new properly scoped job is queued.

### Schedule
A recurring schedule is an explicit versioned per-tenant configuration (60 or 1440 elapsed minutes, not a daily wall-clock/DST guarantee). Each due slot uses its Toronto calendar date. If the local server was off, the next tick materializes at most the latest due slot, records skipped earlier slots and deduplicates it by tenant/schedule-version/slot. Pausing or replacing a schedule does not cancel existing queued jobs. At most 25 unfinished jobs per tenant, enforced by the writer transaction and validated on reopen/restore. Each 50-job view pins every unfinished job first and fills remaining slots with terminal jobs descending by ID. The response exposes an exclusive older-history cursor when more terminal records exist; a separate read-only older page uses that cursor and still pins all unfinished jobs. Changing active work may change page composition; return to newest for newly finished work. Timeline remains available by ID. One-time jobs may be scheduled within seven days, with a five-minute grace on a recent due timestamp. The actual default application remains manual. For optional automatic polling while a local fixture server is running:
```bash
npm run portal -- --persistent --scheduler
```
The opt-in local worker polls every five seconds; each tick handles at most one due job per synthetic tenant. No background process runs after server shutdown. No hosted scheduler, provider credentials or production resource is created. Customer release remains a separate W21 approval.

### Failure and recovery
Atomic claim appends a running event with a 120-second lease, at most one active lease per tenant. Report computation uses a separate atomic transaction, checks the current lease version before processing and compares the persisted publication's full source snapshot and count with the job. An expired lease cannot commit a stale worker. Interrupted or transient failed attempts retry after 60 seconds, then five minutes, at most three attempts; expired leases are recovered when manually processed or by the opted-in worker. Authorized admin can expedite a retry or cancel queued/retry-wait work using exact expected state version. Permanent errors (stale source/date, unpromoted inputs) stop immediately. Unexpected errors are recorded as sanitized PROCESSING_ERROR, not raw database errors. Revocation prevents new claims and processing until valid fixture authority returns.

### Local API
- GET /api/jobs: own-tenant admin queue/schedule state and worker mode; cursor for older finished records if available.
- GET /api/jobs/older?before_id=...: bounded same-tenant page with all active jobs and terminal jobs strictly below the exclusive cursor; no mutations or cross-tenant lookup.
- GET /api/jobs/history?id=...: immutable attempt events for scoped job.
- POST /api/jobs/enqueue: request_id (UUIDv4), mode (dry_run or publish_sample), as_of, due_ms.
- POST /api/jobs/schedule: expected_version, enabled, mode, interval_minutes, first_due_ms.
- POST /api/jobs/tick: empty JSON, materialize latest due occurrence and process one due job.
- POST /api/jobs/cancel and /api/jobs/retry: job_id, expected_version.

All require active fixture admin identity; existing origin/body/rate limits apply. Customers cannot see internal scheduler metadata. Schema v12 creates append-only schedule/job/event records with tenant-scoped relationships; no prior store schedules are auto-enabled. Storage admission/backup rechecks pinned source evidence, event transition chain and successful publication provenance. Exact restoration and simulated lease interruption tested. This is a local single-process engineering rehearsal; production multi-worker database/lock behavior, scheduling SLA, role delegation, live source qualification, security and browser acceptance remain unqualified.

## Next
W23 — Machine-readable OpenAPI and route/role conformance tests, followed by dependency-ordered W24–W29 in WORK-ORDERS.md. Real deployment and customer/provider transfers remain separately gated.
