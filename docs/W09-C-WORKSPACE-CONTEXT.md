# W09.C — browser workspace consistency

## Observed gap and boundary

A cookie is origin-wide; browser JavaScript and the visible selected company/role are tab-local. In the prior fixture portal, two tabs in the same browser context could display Northline and Maple Harbour while a subsequent request from the prior tab carried the latest Maple Harbour session cookie. An onboarding proposal with the same version could then mutate the wrong fictional tenant despite the role checks. This is a browser consistency bug in the local fixture workflow, not evidence of a real customer incident.

## Correction

- Every browser JSON call echoes an independent random per-login workspace context received in a response header. It is not the login cookie or a credential. The cookie, current membership and role continue to authorize access. Mismatched context returns 401 before role-specific handling or side effects.
- Browser direct OCR image and approved export downloads carry the context in an optional query parameter, removed before normal strict query validation. The context does not allow access without the current authorized cookie. No caching or application storage is added. The context is held in JavaScript memory only; the existing no-referrer/no-store headers remain.
- Opening or closing a workspace broadcasts an invalidation signal (no personal data or credential) to other tabs of the same browser origin; stale views clear. Server-side context mismatch protection still works when broadcast is unavailable. Epoch changes suppress stale async responses.
- Cookie-only synthetic command-line fixture callers remain compatible; the new context is defense against accidental stale browser state, not a replacement for production authentication or CSRF requirements. Hosted static sample replay is still isolated per document, with no real session, network API or state persistence.
- The OpenAPI contract describes the context header, optional direct asset parameter and 401 response. Existing 51 operations and domain schemas are unchanged.

## Verification

Run `node --test tests/workspace-context.test.ts` and `node qa/workspace-context-browser.mjs` on the isolated fixture runtime with existing test-only Playwright. A shared-cookie two-tab browser scenario intentionally disables BroadcastChannel so the server must independently reject a stale onboarding mutation; the current tenant can subsequently propose its own scope. Normal BroadcastChannel clears the stale tab; HTTP assertions verify stale read/write/logout/direct binary requests, wrong role, context without cookie denial and unchanged state after rejection. The exact-hosted candidate additionally runs the existing full browser and static-replay regressions, fixture hash checks, all automated tests, and verifies production admission remains blocked.

No actual customer data, live provider, real consent, external communications, publication or deployment. Production identity, security and approval requirements remain unchanged. Rollback: revert the candidate on main; no schema or data migration.
