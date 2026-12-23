# W10.A — final local release qualification

Scope: synthetic ImportClose Canada engineering only. No production deployment, real records, provider traffic or paid services. Qualification is local and does not establish production security or legal compliance.

## Acceptance checks

- Full automated suite and fixture manifest checks; isolated allowlisted package repeats tests, fixtures, pilot and connector rehearsals and rejects modified files.
- Two additional release tests exercise cross-tenant and role denial, duplicate/invalid query and cookie handling, CSRF, content-type and body-size limits, security headers and the absence of unauthorized writes. Tampered evidence-request storage and backup digest changes must fail integrity checks.
- Run `npm test`, `npm run check`, `npm run staging:rehearsal`. Do not distribute or deploy the fixture package as a live service.
- Browser script covers onboarding, operations, evidence-request and reply/closure workflows, tenant scope and responsive views. Script syntax check passes. Actual invocation `CHROMIUM_PATH=/usr/bin/chromium node qa/portal-browser.mjs` failed: /usr/lib/chromium/chromium missing. Browser screenshots, visual, keyboard and assistive-technology acceptance remain unverified.
- `npm run readiness` must refuse production admission (exit 2). All eight gates remain blocked: browser/accessibility, real identity/access, hosting/secrets, privacy/contract, customer source formats, production security/recovery, customer pilot and external integrations. See [gate register](../qa/production-gates.json).

The final local qualification includes the W11.A handover test. No approval to collect or process real data, deploy a host, establish a provider connection or make a customs/payment/ledger change is inferred. A hosted security assessment, realistic source qualification and customer acceptance are separate release conditions.
