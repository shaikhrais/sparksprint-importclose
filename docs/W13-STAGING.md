# W13 — Isolated staging candidate rehearsal (synthetic only)

A **local, temporary, fixture-only** staging candidate is prepared from an explicit runtime, fixture, documentation and test allowlist. No dependencies installed, external service started, customer data accessed, hosting allocated, or production deployment performed. Node 24+ required.

`npm run staging:rehearsal` builds two copies in a fresh private temporary directory, checks their identical SHA-256 manifest digest and all individual file SHA-256/byte counts, executes the fixture check and complete automated suite plus the pilot and integration rehearsals in the isolated candidate, then corrupts one copied asset and verifies rejection while the separate copy stays intact. Temporary copies are deleted. The manifest digest must be pinned independently; it is not a signature or trusted provenance service. The rehearsal does not perform an actual hosted rollback.

## Browser and source accessibility improvements

Keyboard skip link, labelled navigation with current page, labelled reconciliation date, named dialog with focus restoration, scrollable table regions, clear session close and expired-session data clearing, and responsive control/minimum-size improvements in the original portal. Browser QA exercises keyboard access, admin staging/mapping/reconciliation, evidence, same-tenant customer read-only state, logout, 320/390/768px responsive pages, no external requests and desktop screenshots if requested. Run `CHROMIUM_PATH=/path/to/chromium node qa/portal-browser.mjs` with an installed compatible local browser/Playwright; optional QA_SCREENSHOTS must point to a private directory. Chromium launch was attempted on 2026-12-23 and failed: launcher exists but /usr/lib/chromium/chromium is missing. Actual layout, keyboard interaction, and assistive technology checks are **not yet verified**.

## Hosted stage prerequisites

1. Separately authorize isolated staging infrastructure and confirm budget, location, operator, access scope, retention and no public access. Do not publish the synthetic persona-switching portal on the Internet: it intentionally has no real identity provider.
2. Verify browser and manual accessibility acceptance using synthetic data.
3. Select and test real authentication/MFA, role provisioning, secret handling and isolated storage/backup in a separate implementation. The synthetic SQLite service is not a hosted production architecture.
4. Verify controlled deploy/rollback, security and accessibility reviews, then customer-authorized redacted exports and pilot agreements. Keep every relevant W10 release gate blocked until independently qualified.
5. Only after customer/provider authorization enable actual data connections. Never send credentials or real records to this repo.

Local candidate verification is not production readiness.
