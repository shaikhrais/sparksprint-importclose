# W01 data contract — v0.1.0 (draft)
Every inbound adapter will resolve its tenant from authenticated, server-side membership and store its original file/version/hash and source-row reference. The packet tenant here is synthetic only. Ingestion must not trust tenant identifiers from a request or CSV. W03 will create a raw-evidence mapping pipeline and validate checksums after quarantine. CSVs in fixtures are proposed normalized templates, not samples of official proprietary or government formats. Unknown critical fields block normalization; optional unknown values are explicitly null (not zero); invalid records go to an exception process. All amounts are integer minor units within JavaScript safe integer range; invoice price is per whole unit in these example rows. Fractional quantity and currencies with differing minor-unit rules need approved adapters before live use. Country/currency formats currently validate syntax rather than ISO reference membership; reference dictionaries and currency conversion will be implemented later.

## Sources and cadence
| Dataset | Source owner / cadence | Required identity |
|---|---|---|
| suppliers | procurement, changes | supplier_id |
| purchase_orders | purchasing ERP, every PO revision | po_id + line_id |
| invoices | supplier invoices, per shipment | invoice_id + line_id + PO line |
| shipments | forwarder / packing / BOL, per shipment event | shipment_id + PO line |
| inspections | quality team or inspection partner, per lot | inspection_id + shipment_id |
| documents | importer/broker/forwarder, per file version | document_id + record_version + shipment |
| freight | carrier quote/invoice, per invoice | freight_id + shipment |
| customs | authorized broker CAD export, filing/adjustment | cad_id + cad_version + shipment + account |
| receipts | warehouse GRN, per receipt | receipt_id + shipment + SKU |
| statements | authorized importer SOA, monthly | statement_id + account + period |
| postings | authorized CARM history, per export | posting_id + statement + account |
| broker_lines | broker invoice detail, weekly/monthly | row_id + fee_ref + CAD |
| ledger | controller AP/GL export, period close | ledger_id + account + period |
| payments | authorized read-only payment CSV, period close | payment_id + account + reference |
| cost_policies | controller, actual approvals/version | policy_id + version + shipment |
| cost_components | approved expense source records, per event | component_id + shipment + reference |

## Control rules
A valid normalized row can still indicate a business discrepancy. Two distinct source rows with repeated fee reference are not silently deleted: later financial engine flags a candidate duplicate. Exact duplicated row ID rejected as malformed packet. Source document status missing does not prove customs noncompliance. CARM signed convention: opening plus positive charges minus payments/credits plus signed adjustments equals closing; negative means credit balance, not proof of cash refund. Physical quality and disposition require authorized human review. Provisional costs cannot be published as final when policy/expenses are pending.

## MVP limitations
One PO line / shipment record in fixtures, not a production multi-line/shipment relation. Multi-line model, splits, returns, partial payments, revisions and currencies must be tested as W03-W08 develop. Current validator only checks normalized synthetic record structure and selected references. Full ISO reference validation, record-level evidence IDs and provenance, revision selection, schema registry and matching engine are pending.
