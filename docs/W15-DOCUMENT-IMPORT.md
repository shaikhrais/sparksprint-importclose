# W15 — Document extraction and mapping for CSV, XLSX and text PDF

**Local synthetic rehearsal only, reviewed 2026-12-23.** No actual importer files, source system access, external parser API, OCR service, paid dependency, production uploads or deployment. New functions are not exposed through the existing demo portal. Linux/Python 3 with the locally installed openpyxl 3.1.5, pypdf 6.21.4 and ReportLab 4.4.10 was used; no installation occurred. Node 24+ still required. Direct tested dependencies are recorded in requirements-fixture.txt (not a locked or vulnerability-qualified dependency tree). The Python helper has Linux resource limits, bounded stdin/output and a subprocess timeout. These controls **are not** a real hostile-document parser sandbox.

## Supported synthetic sample templates

| Input | Rehearsed use | Accepted format and limitation |
|---|---|---|
| CSV | Remaining 13 normalized datasets per tenant | Existing bounded UTF-8 CSV parser; exact header mapping, no formula-like values. |
| XLSX | Purchase order and warehouse receipt export | One visible sheet named Records, known headers, exact text or General-format safe integer cells; explicit decimal money text and ISO date strings. ZIP parts allowlisted, bounded expansion, reject unexpected parts, DTD/entity declarations, external links, active features, formula/error cells, hidden rows/columns, merges and additional worksheets. No XLS, XLSM, formulas or ambiguous floating/date-formatted cells. |
| PDF | Commercial invoice | One-page deliberately marked, text-only synthetic invoice grid with precise column delimiter, explicit header/end marker, simple unfiltered text stream. No OCR, arbitrary table inference, image PDFs, multi-page layouts, attachments, encrypted/active document processing. Unsupported documents require manual review; no invented values. |

Excel and PDF documents are genuinely generated as binaries from the two committed fictional source packets, then extracted using openpyxl and pypdf; ReportLab only generates the controlled PDF fixture. They simulate example file layout, not actual vendor exports. In the example PDF, CAD 20.00 unit and CAD 20,000.00 line amount go through W04's explicit two-decimal major-to-minor conversion (2,000 and 2,000,000 cents). No float/FX guessing.

## Verified end-to-end process
1. Read exact bundled source fixture and verify its manifest digest. Generate the chosen source format locally. Extract to a derived CSV; keep original bytes in a temporary in-memory evidence ledger, hashes of original and derived, source location (CSV logical record, Excel sheet/row, PDF page/text line), fixture tenant, mapping and extractor version. Reject unknown template/header, invalid input or formula.
2. Build review digest over extraction metadata, both hashes, row locations and mapping. The fixture owner explicitly acknowledges the digest before any of the batch is staged. Reparse the original and compare to the derived result and digest; wrong tenant/reviewer or modified content fails closed. This is a simulated approval, not legal authority, digital signature or actual human review.
3. Submit gathered approved derivatives to existing W03 staging, validate hash and row count, W04 versioned field mapping and preview (no errors), atomic promotion. Record original-to-derived-to-upload/promotion/canonical linkage in the temporary evidence ledger and existing audit events. No schema migration to durable production storage. Verify each canonical record against the independent bundled typed packet, original hash and source location. Original binary isn't falsely described as the CSV source SHA.
4. Run actual W05–W08 four reconciliation groups, all ten service layers, compare exact rule IDs and costs to independent acceptance oracle. Repeat unchanged derived uploads and promotion/runs to verify idempotency, verify tenant-scoped report access. Identical-derived retry is tested; original binary object deduplication/new-version policy remains to be designed for actual hosted ingestion.
5. Run `npm run document:rehearsal`. Both companies: 26 CSVs, 4 XLSX, 2 PDF, 67 canonical records, 9/0 review candidates, CAD 23,110/16,560 illustrative landed costs, no duplicate rows. Local tests: 11 new cases, 188 total.

## Next real-format prerequisites
- Customer authorization and securely redacted actual export samples from procurement, warehouse, logistics, accounting and broker systems; version mappings with an independent reviewer. Compare control totals, row and page counts, currency, units, missing values, duplicates and original evidence. Actual vendor document formats are unknown.
- Maintain stable original object identifiers and hashes in approved encrypted quarantine, scanner/CDR, sandbox/no-network worker, strict archive decompression/CPU/memory/time controls, authenticated tenant-bound upload permission and malware/active file detection. Keep content out of application logs. Independently qualify penetration/fuzz tests, parser/dependency security and supply chain. No trusted approval based on file extension or hash alone.
- Scanned PDF/OCR: separately research and test local tools (e.g. Tesseract with explicit confidence thresholds and reviewer confirmation), align exact page/bounding boxes and source values. Never guess quantities, customs values, rates, tax or identifiers. Uncertain/missing fields block promotion. Tesseract is a candidate only; not integrated in this work order.
- Approve durable evidence retention/deletion and redaction, tenant provenance, immutable review records, operator correction/versioning and exception response. Real extraction remains blocked until W10/W11/W14 security/privacy/customer gates pass.

Sources reviewed:
- openpyxl tutorial and parser options: https://openpyxl.readthedocs.io/en/stable/tutorial.html
- pypdf text extraction: https://pypdf.readthedocs.io/en/stable/user/extract-text.html
- OWASP file upload defense guidance: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
- Candidate OCR open-source repository (not yet evaluated here): https://github.com/tesseract-ocr/tesseract
