# W10.A — final local release qualification

Scope: synthetic ImportClose Canada engineering only. No production deployment, real records, provider traffic or paid services. Qualification is local and does not establish production security or legal compliance.

## Acceptance checks

- Full automated suite and fixture manifest checks; isolated allowlisted package repeats tests, fixtures, pilot and connector rehearsals and rejects modified files.
- Two additional release tests exercise cross-tenant and role denial, duplicate/invalid query and cookie handling, CSRF, content-type and body-size limits, security headers and the absence of unauthorized writes. Tampered evidence-request storage and backup digest changes must fail integrity checks.
- Run `npm test`, `npm run check`, `npm run staging:rehearsal`. Do not distribute or deploy the fixture package as a live service.
- Browser script covers onboarding, operations, evidence-request and reply/closure workflows, tenant scope and responsive views. Script syntax check passes. Actual invocation `CHROMIUM_PATH=/usr/bin/chromium node qa/portal-browser.mjs` failed: /usr/lib/chromium/chromium missing. Browser screenshots, visual, keyboard and assistive-technology acceptance remain unverified.
- `npm run readiness` must refuse production admission (exit 2). All eight gates remain blocked: browser/accessibility, real identity/access, hosting/secrets, privacy/contract, customer source formats, production security/recovery, customer pilot and external integrations. See [gate register](../qa/production-gates.json).

The final local qualification includes the W11.A handover test. No approval to collect or process real data, deploy a host, establish a provider connection or make a customs/payment/ledger change is inferred. A hosted security assessment, realistic source qualification and customer acceptance are separate release conditions.

## Supplemental hosted synthetic CI qualification (2026-12-23)

[Verified GitHub Actions run 51433705412](https://github.com/shaikhrais/sparksprint-importclose/actions/runs/51433705412) at commit `504b9899a5b4cbb7834a8a5d06afd2e29fddc516`: all steps passed, including Chromium desktop 1440px admin/customer and 320/390/768px customer navigation, keyboard focus/escape, OCR field review, versioned evidence, report deduplication and preservation, fresh review after changed evidence, customer receipt, scoped intake and operations, no page overflow or external requests, 32 source hashes and 261/261 automated tests. The runner was standard public-repository GitHub-hosted; only generated fixtures accessed, no deployment or persistent infrastructure. Earlier runs identified test assertions that incorrectly counted navigation as report history and assumed review annotations carried to changed reports; corrected assertions were independently validated. Manual visual and assistive-technology acceptance still pending, all eight production gates remain blocked.
