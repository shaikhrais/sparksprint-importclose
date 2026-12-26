# W23 — Local fixture API contract

## Scope

The local portal exposes its OpenAPI 3.1 contract at `GET /api/openapi.json`, or read the checked-in [openapi.json](openapi.json). Generate it with `npm run openapi:generate`. All 56 operations (including the contract itself) are listed by exact HTTP method and path. No external OpenAPI UI, hosting, dependency or real customer payload is required.

- Public within the existing loopback guard: fixture login and contract metadata only.
- Both roles: own-tenant dashboard, published reports, document summary, tasks, approved exports and logout.
- Customer only: approved-export receipt acknowledgment.
- Admin only: source staging, promotion, reconciliation, current evidence, annotations, OCR verification/import, task changes, export approval and job controls.
- Every protected route derives tenant and role exclusively from the fixture session. Undocumented method/path pairs are rejected. Extra, missing and repeated query fields now fail closed (including POST query fields and evidence requests). Existing body, Origin, loopback, rate and service validation remain in place. No real credentials or tenant selection parameters.
- Request schemas identify exact field names, enumerations, nested OCR review fields and byte limits (2 KiB, or 8 KiB for OCR review). Numeric/date/resource constraints and state transitions still rely on the actual services. JSON results include named envelopes and common reusable schemas; complex rule output, nested domain records and some version-specific payloads deliberately remain open-ended. Error responses describe representative status/code behavior, not every service-specific error.
- Replay behavior is operation-specific: job request-key conflict, versioned edits, approval-digest conflict, unchanged source/result reuse and receipt deduplication are not interchangeable. There is no generic retry-all policy.

## Verification

`node --test tests/portal-contract.test.ts` independently enumerates dispatch literals, compares generated/tracked/served metadata, tests all protected route roles, rejects extra/duplicate/missing query keys and malformed mutation envelopes, checks selected real success payloads against the documented schema subset, and exercises replay on the local fixture workflows. It is not a complete OpenAPI specification validator or production API certification.

Run `npm test`, `npm run check`, `npm run staging:rehearsal`, and `npm run readiness`. The local contract does not qualify hosted security, identity, permissions, regulatory workflows, customer data or browser rendering. W24 is controlled synthetic tenant onboarding and source acceptance.
 
The W09.D service-scope routes are fictional quote request/draft/receipt/withdrawal only; no commercial commitment, payment, actual customer data or consent to data intake. The W09.C browser context is not an authentication credential; existing current cookie/membership/role checks are authoritative.
