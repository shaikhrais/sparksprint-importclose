'use strict';
// Educational reference register; never a customs filing or tariff decision engine.
const TRADE_KB = {
  "asOf": "2026-12-23",
  "sources": {
    "cad": [
      "CBSA D17-1-10 — coding and sample CADs (2024-10-21)",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d17/d17-1-10-eng.html"
    ],
    "cadpdf": [
      "Official CAD sample layouts, Appendix A (PDF)",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/pdf/d17-1-10-eng.pdf#page=46"
    ],
    "946": [
      "Official BSF946 exception declaration (blank PDF link and fields)",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/bsf946-eng.html"
    ],
    "ci1": [
      "Official CI1 Canada Customs Invoice (2013-02-01)",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/ci1-eng.html"
    ],
    "invoice": [
      "CBSA D1-4-1 — invoice requirements",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d1/d1-4-1-eng.html"
    ],
    "release": [
      "CBSA D17-1-4 — release",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d17/d17-1-4-eng.html"
    ],
    "cargo": [
      "CBSA D3-1-1 — cargo and conveyance",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d3/d3-1-1-eng.html"
    ],
    "a8": [
      "Official A8A(B) cargo control document (2018-08-15)",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/a8a-b-eng.html"
    ],
    "awb": [
      "CBSA D3-2-1 — air; Appendix A AWB",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d3/d3-2-1-eng.html"
    ],
    "tariff": [
      "Canadian Customs Tariff T2026-3 (effective 2026-12-01)",
      "https://www.cbsa-asfc.gc.ca/trade-commerce/tariff-tarif/2026/"
    ],
    "origin": [
      "CBSA D11-4-2 — proof of origin (2022-06-29; under review)",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d11/d11-4-2-eng.html"
    ],
    "cusma": [
      "CUSMA Chapter 5, Annex 5-A — minimum data elements",
      "https://www.international.gc.ca/trade-commerce/assets/pdfs/agreements-accords/cusma-aceum/r-cusma-05.pdf"
    ],
    "carm": [
      "CARM registration — Canada.ca",
      "https://www.canada.ca/en/border-services-agency/services/carm/register.html"
    ],
    "soa": [
      "CBSA daily notices and statements of account",
      "https://www.cbsa-asfc.gc.ca/prog/arl-glcc/dnsa-aqrc-eng.html"
    ],
    "815": [
      "Official BSF815 EDI application",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/bsf815-eng.html"
    ],
    "adj": [
      "CBSA D17-2-1 — adjustments (2024-10-21)",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d17/d17-2-1-eng.html"
    ],
    "correction": [
      "Customs Notice 26-03 — correction versus adjustment",
      "https://www.cbsa-asfc.gc.ca/publications/cn-ad/cn26-03-eng.html"
    ],
    "retention": [
      "CBSA D17-1-21 — import records",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d17/d17-1-21-eng.html"
    ],
    "900": [
      "Official BSF900 — alternative record location (2025-01-13)",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/bsf900-eng.html"
    ],
    "865": [
      "Official BSF865 commercial temporary admission exception",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/bsf865-eng.html"
    ],
    "temp": [
      "CBSA D8-1-1 — temporary imports (2025-10-22)",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d8/d8-1-1-eng.html"
    ],
    "e29": [
      "Official E29B temporary admission permit",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/e29b-eng.html"
    ],
    "k11": [
      "Official K11 certificate of damaged goods",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/k11-eng.html"
    ],
    "export": [
      "CBSA D20-1-1 — exporter reporting (2024-10-24)",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d20/d20-1-1-eng.html"
    ],
    "831": [
      "Official BSF831 exporter reporting application (2024-01-29)",
      "https://www.cbsa-asfc.gc.ca/publications/forms-formulaires/bsf831-eng.html"
    ],
    "ndr": [
      "CBSA no-declaration-required codes (2023-09-22)",
      "https://www.cbsa-asfc.gc.ca/services/export/ndr-adr-eng.html"
    ],
    "statcan": [
      "Statistics Canada 2026 Canadian Export Classification",
      "https://www150.statcan.gc.ca/n1/pub/65-209-x/65-209-x2026001-eng.htm"
    ],
    "b13": [
      "CBSA D3-1-8 — cargo export reporting",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d3/d3-1-8-eng.html"
    ],
    "cfia": [
      "CFIA food imports step-by-step guide",
      "https://inspection.canada.ca/en/making-trading-food/food-imports/step-step-guide"
    ],
    "airs": [
      "CFIA AIRS registration types and LPCO document codes",
      "https://inspection.canada.ca/en/importing-food-plants-animals/airs/registration-types"
    ],
    "wood": [
      "CFIA D-98-08 — wood packaging requirements",
      "https://inspection.canada.ca/en/plant-health/invasive-pests-and-plants/directives/forest-products/98-08"
    ],
    "medical": [
      "Health Canada — importing medical devices",
      "https://www.canada.ca/en/health-canada/services/drugs-health-products/compliance-enforcement/importation-exportation/regulatory-importing-medical-devices.html"
    ],
    "cites": [
      "Environment Canada — CITES permits",
      "https://www.canada.ca/en/environment-climate-change/services/convention-international-trade-endangered-species/permits.html"
    ],
    "vehicle": [
      "CBSA D19-12-1 — vehicle importation",
      "https://www.cbsa-asfc.gc.ca/publications/dm-md/d19/d19-12-1-eng.html"
    ],
    "gac": [
      "Global Affairs Canada permit forms, including EXT1466",
      "https://www.international.gc.ca/controls-controles/report-rapports/list_liste/forms-formulaires.aspx?lang=eng"
    ],
    "sima": [
      "CBSA SIMA measures in force",
      "https://www.cbsa-asfc.gc.ca/sima-lmsi/mif-mev/"
    ],
    "eccrd": [
      "CBSA Electronic Commerce Client Requirements Documents",
      "https://www.cbsa-asfc.gc.ca/eservices/eccrd-eng.html"
    ],
    "valuation": [
      "CBSA customs valuation handbook",
      "https://www.cbsa-asfc.gc.ca/import/valuation-valeur/customs-val-douane-eng.html"
    ]
  },
  "records": [
    {
      "id": "cad-c",
      "category": "Customs",
      "direction": "Import",
      "status": "Current",
      "form": "BSF863",
      "title": "CARM Commercial Accounting Declaration — type C",
      "owner": "Importer / broker; CARM",
      "why": "Official accounting-and-release declaration; ties declared value and taxes to goods.",
      "fields": [
        "Transaction number",
        "Importer BN15",
        "Cargo control number",
        "HS and origin",
        "Value for duty",
        "Duties and taxes"
      ],
      "match": "Match commercial invoice, release reference and ledger; flag discrepancies.",
      "services": [
        "customs",
        "finance",
        "cost",
        "audit"
      ],
      "sources": [
        "cad",
        "cadpdf",
        "tariff"
      ],
      "layout": "Government PDF sample"
    },
    {
      "id": "cad-other",
      "category": "Customs",
      "direction": "Import",
      "status": "Current",
      "form": "BSF864",
      "title": "CARM Commercial Accounting Declaration — other types",
      "owner": "Importer / broker; CARM",
      "why": "Current official accounting document for non-C types; keep each version for reconciliation.",
      "fields": [
        "CAD type",
        "Transaction and version",
        "Importer",
        "Invoice and commodity lines",
        "Duty/tax totals"
      ],
      "match": "Join transaction and version to invoice, DN and SOA; never treat duplicate versions as new costs.",
      "services": [
        "customs",
        "finance",
        "cost",
        "audit"
      ],
      "sources": [
        "cad",
        "cadpdf"
      ],
      "layout": "Government PDF sample"
    },
    {
      "id": "exception",
      "category": "Customs",
      "direction": "Import",
      "status": "Conditional",
      "form": "BSF946",
      "title": "Exception Commercial Accounting Declaration",
      "owner": "Importer / CBSA",
      "why": "Paper exception when electronic declaration is not possible under permitted conditions; not ordinary filing.",
      "fields": [
        "Field 1 type",
        "4 CAD transaction",
        "11 importer",
        "15 CCN",
        "38 invoice",
        "58 tariff classification",
        "78 value for duty",
        "129 total"
      ],
      "match": "Capture printed field IDs separately; reconcile official CARM output.",
      "services": [
        "customs",
        "finance",
        "audit"
      ],
      "sources": [
        "946",
        "cad"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "ci1",
      "category": "Commercial",
      "direction": "Import",
      "status": "Conditional",
      "form": "CI1",
      "title": "Canada Customs Invoice",
      "owner": "Seller / importer",
      "why": "Supplies invoice information when the commercial invoice does not provide all required information; not the CARM duty bill.",
      "fields": [
        "1 vendor",
        "3 PO reference",
        "7 origin",
        "10 currency",
        "12 description",
        "13 quantity",
        "14 unit price",
        "15 total",
        "17 invoice total",
        "23–25 valuation details"
      ],
      "match": "Compare order, shipment, origin, and declared value; flag missing evidence.",
      "services": [
        "purchase",
        "documents",
        "customs",
        "cost"
      ],
      "sources": [
        "ci1",
        "invoice",
        "valuation"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "invoice",
      "category": "Commercial",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Commercial invoice",
      "owner": "Seller",
      "why": "Evidence of sale, goods, price and payment terms; primary document for quantity, price and valuation checks.",
      "fields": [
        "Invoice number/date",
        "Seller/buyer",
        "PO",
        "SKU and description",
        "Quantity/UOM",
        "Currency/unit price",
        "Total",
        "Terms/origin where applicable"
      ],
      "match": "PO ↔ invoice ↔ packing list ↔ CAD; compare currencies and authorized differences.",
      "services": [
        "purchase",
        "documents",
        "customs",
        "finance",
        "cost"
      ],
      "sources": [
        "invoice"
      ],
      "layout": "Commercial vendor layout"
    },
    {
      "id": "po",
      "category": "Commercial",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Purchase order / sales order",
      "owner": "Buyer / seller",
      "why": "Establishes ordered quantities and agreed price before shipping.",
      "fields": [
        "Order ID",
        "Revision",
        "Supplier/customer",
        "SKU",
        "Qty/UOM",
        "Unit price/currency",
        "Terms"
      ],
      "match": "Match approved revision to invoice and received quantities.",
      "services": [
        "suppliers",
        "purchase",
        "documents"
      ],
      "sources": [],
      "layout": "Commercial ERP layout"
    },
    {
      "id": "packing",
      "category": "Commercial",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Packing list",
      "owner": "Supplier / shipper",
      "why": "Records what was physically packed, by package and product; differs from financial invoice.",
      "fields": [
        "Shipment ID",
        "Carton/pallet count",
        "SKU",
        "Qty/UOM",
        "Net/gross weight",
        "Marks"
      ],
      "match": "Compare ordered, packed, shipped, received and accepted.",
      "services": [
        "purchase",
        "documents",
        "warehouse",
        "quality"
      ],
      "sources": [],
      "layout": "Commercial shipper layout"
    },
    {
      "id": "bol",
      "category": "Transport",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal CBSA number",
      "title": "Bill of lading",
      "owner": "Carrier / forwarder",
      "why": "Evidence of consignment and carriage; shipment reference anchors logistics matching.",
      "fields": [
        "BOL number",
        "Shipper/consignee",
        "Carrier",
        "Origin/destination",
        "Packages/weight",
        "Container/booking"
      ],
      "match": "Join cargo and invoice references; verify movement evidence.",
      "services": [
        "documents",
        "logistics",
        "warehouse"
      ],
      "sources": [
        "cargo"
      ],
      "layout": "Commercial carrier layout"
    },
    {
      "id": "awb",
      "category": "Transport",
      "direction": "Both",
      "status": "Commercial",
      "form": "IATA AWB format",
      "title": "Air waybill",
      "owner": "Air carrier / forwarder",
      "why": "Identifies air shipment and carriage; helps distinguish master and house shipments.",
      "fields": [
        "MAWB/HAWB",
        "Shipper/consignee",
        "Airports",
        "Pieces",
        "Weight",
        "Charges"
      ],
      "match": "Join carrier records and cargo control reference; avoid duplicate charges.",
      "services": [
        "documents",
        "logistics"
      ],
      "sources": [
        "awb"
      ],
      "layout": "Official memo example"
    },
    {
      "id": "aci",
      "category": "Transport",
      "direction": "Import",
      "status": "Current",
      "form": "ACI / eManifest (electronic)",
      "title": "Cargo and conveyance records",
      "owner": "Carrier / freight forwarder",
      "why": "Pre-arrival cargo/conveyance reporting evidence; paper is not the universal default.",
      "fields": [
        "CCN",
        "Carrier code",
        "Conveyance ID",
        "Mode",
        "Arrival",
        "Cargo status"
      ],
      "match": "Match cargo control with authorized release and delivery evidence.",
      "services": [
        "logistics",
        "customs",
        "audit"
      ],
      "sources": [
        "cargo",
        "eccrd"
      ],
      "layout": "Electronic message"
    },
    {
      "id": "a8",
      "category": "Transport",
      "direction": "Import",
      "status": "Conditional",
      "form": "A8A(B)",
      "title": "In-bond cargo control document",
      "owner": "Carrier / CBSA",
      "why": "Tracks customs-controlled cargo where the paper document is applicable.",
      "fields": [
        "CCN",
        "Carrier",
        "Consignee",
        "Packages",
        "Weight",
        "Destination",
        "Control references"
      ],
      "match": "Check in-bond movement reference against shipment; do not assume release.",
      "services": [
        "logistics",
        "customs",
        "audit"
      ],
      "sources": [
        "a8",
        "cargo"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "release",
      "category": "Customs",
      "direction": "Import",
      "status": "Current",
      "form": "PARS / RMD / IID",
      "title": "Release request and release evidence",
      "owner": "Authorized broker / importer",
      "why": "Release precedes final accounting in many workflows; a submitted request is not proof of release.",
      "fields": [
        "CCN",
        "Transaction/reference",
        "Importer",
        "Release status/date",
        "Goods details"
      ],
      "match": "Link release status to cargo and CAD; missing confirmation remains unknown.",
      "services": [
        "customs",
        "logistics",
        "audit"
      ],
      "sources": [
        "release",
        "eccrd"
      ],
      "layout": "Electronic message / provider output"
    },
    {
      "id": "origin",
      "category": "Customs",
      "direction": "Import",
      "status": "Conditional",
      "form": "CUSMA Annex 5-A",
      "title": "Certification of origin",
      "owner": "Qualified certifier",
      "why": "Supports preferential tariff claims when applicable; no single prescribed CUSMA form.",
      "fields": [
        "Certifier role",
        "Certifier/exporter/producer/importer details",
        "Goods and HS6",
        "Origin criterion",
        "Blanket period if any",
        "Signature/date"
      ],
      "match": "Verify evidence presence, date, goods and origin; broker determines eligibility.",
      "services": [
        "suppliers",
        "customs",
        "documents",
        "cost"
      ],
      "sources": [
        "cusma",
        "origin",
        "tariff"
      ],
      "layout": "Commercial certificate; official annex"
    },
    {
      "id": "permit",
      "category": "Regulated",
      "direction": "Both",
      "status": "Conditional",
      "form": "EXT1466",
      "title": "Import/export permit application and issued permit",
      "owner": "Global Affairs Canada / applicant",
      "why": "Controlled goods may require permits; an application is not an issued permit.",
      "fields": [
        "EIPA file no.",
        "Product",
        "Quantity",
        "Country",
        "Permit number",
        "Validity",
        "Conditions"
      ],
      "match": "Match issued permit number, product and available quantities.",
      "services": [
        "suppliers",
        "customs",
        "documents",
        "audit"
      ],
      "sources": [
        "gac"
      ],
      "layout": "Official application; issued permit separate"
    },
    {
      "id": "food",
      "category": "Regulated",
      "direction": "Import",
      "status": "Conditional",
      "form": "SFC licence / AIRS / IID LPCO",
      "title": "Food import licence and requirements",
      "owner": "CFIA / importer",
      "why": "Product-specific food import rules and licence evidence; AIRS determines current requirements.",
      "fields": [
        "Licence ID",
        "Product classification",
        "Origin",
        "Destination",
        "LPCO/registration type",
        "Validity"
      ],
      "match": "Compare goods and issuer evidence; route applicability to specialist.",
      "services": [
        "suppliers",
        "customs",
        "quality",
        "documents"
      ],
      "sources": [
        "cfia",
        "airs",
        "eccrd"
      ],
      "layout": "Agency records; product-specific"
    },
    {
      "id": "wood",
      "category": "Regulated",
      "direction": "Import",
      "status": "Conditional",
      "form": "ISPM 15 mark",
      "title": "Wood packaging treatment evidence",
      "owner": "Packaging supplier",
      "why": "Regulated solid-wood packaging may need compliant treatment and marking.",
      "fields": [
        "Country code",
        "Producer/treatment mark",
        "Packaging type",
        "Inspection evidence"
      ],
      "match": "Inspect packaging mark and exemptions; do not certify compliance from OCR.",
      "services": [
        "suppliers",
        "quality",
        "customs"
      ],
      "sources": [
        "wood"
      ],
      "layout": "Physical mark / photo"
    },
    {
      "id": "medical",
      "category": "Regulated",
      "direction": "Import",
      "status": "Conditional",
      "form": "MDEL / MDL",
      "title": "Medical device licensing records",
      "owner": "Health Canada / importer",
      "why": "Relevant establishment and device licences depend on activity and class.",
      "fields": [
        "Licence number",
        "Device identifier/class",
        "Importer",
        "Validity"
      ],
      "match": "Check evidence with licence owner and regulatory specialist.",
      "services": [
        "suppliers",
        "quality",
        "customs"
      ],
      "sources": [
        "medical"
      ],
      "layout": "Agency licence record"
    },
    {
      "id": "cites",
      "category": "Regulated",
      "direction": "Both",
      "status": "Conditional",
      "form": "CITES permit",
      "title": "Protected species import/export permit",
      "owner": "Competent authority",
      "why": "Controls trade in listed specimens and derivatives; product-specific.",
      "fields": [
        "Permit no.",
        "Species",
        "Quantity",
        "Origin/destination",
        "Validity"
      ],
      "match": "Link specimen identity and permit; escalate discrepancies.",
      "services": [
        "customs",
        "quality",
        "audit"
      ],
      "sources": [
        "cites"
      ],
      "layout": "Agency permit"
    },
    {
      "id": "vehicle",
      "category": "Regulated",
      "direction": "Import",
      "status": "Conditional",
      "form": "Form 1 / RIV e-Form 1",
      "title": "Vehicle import record",
      "owner": "CBSA / RIV",
      "why": "Documents eligible vehicle entry and applicable subsequent requirements.",
      "fields": [
        "VIN",
        "Importer",
        "Vehicle details",
        "Entry date",
        "RIV reference"
      ],
      "match": "Compare VIN and entry evidence; check applicable requirements.",
      "services": [
        "customs",
        "quality",
        "audit"
      ],
      "sources": [
        "vehicle"
      ],
      "layout": "Agency / RIV record"
    },
    {
      "id": "temp",
      "category": "Customs",
      "direction": "Import",
      "status": "Conditional",
      "form": "BSF865",
      "title": "Exception commercial temporary admission",
      "owner": "Importer / CBSA",
      "why": "Special temporary admission exception; normal commercial workflow uses CARM.",
      "fields": [
        "Goods",
        "Reason",
        "Entry reference",
        "Expiry",
        "Security",
        "Export evidence"
      ],
      "match": "Track deadlines and exit evidence; authorized review.",
      "services": [
        "customs",
        "audit"
      ],
      "sources": [
        "865",
        "temp"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "e29",
      "category": "Legacy & special",
      "direction": "Both",
      "status": "Conditional",
      "form": "E29B / ATA carnet",
      "title": "Temporary admission / re-export evidence",
      "owner": "CBSA / issuing association",
      "why": "May matter for historical or specified temporary movements; not universal commercial CARM form.",
      "fields": [
        "Permit/carnet number",
        "Goods",
        "Expiry",
        "Exit endorsement"
      ],
      "match": "Link re-export and prior admission; verify applicability.",
      "services": [
        "customs",
        "audit"
      ],
      "sources": [
        "e29",
        "temp",
        "ndr"
      ],
      "layout": "Official form / carnet"
    },
    {
      "id": "k11",
      "category": "Regulated",
      "direction": "Import",
      "status": "Conditional",
      "form": "K11",
      "title": "Certificate of damaged goods",
      "owner": "CBSA / eligible applicant",
      "why": "Special customs damage evidence, not a routine warehouse quality document.",
      "fields": [
        "Transaction",
        "Goods",
        "Damage details",
        "Timing",
        "Authorization"
      ],
      "match": "Keep customs damage evidence separate from general inspection.",
      "services": [
        "quality",
        "customs",
        "audit"
      ],
      "sources": [
        "k11",
        "cad"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "quote",
      "category": "Transport",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Freight quote and invoice",
      "owner": "Carrier / forwarder",
      "why": "Measures billed freight, accessorials and currency against authorized quote.",
      "fields": [
        "Quote ID",
        "Shipment/BOL",
        "Charge type",
        "Currency",
        "Approved amount",
        "Billed amount"
      ],
      "match": "Compare invoice to accepted quote and accessorial approval.",
      "services": [
        "logistics",
        "finance",
        "cost"
      ],
      "sources": [],
      "layout": "Commercial carrier layout"
    },
    {
      "id": "grn",
      "category": "Warehouse & quality",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Goods receipt / warehouse acceptance",
      "owner": "Warehouse / 3PL",
      "why": "Records actual received quantities, short receipts and rejected items.",
      "fields": [
        "Receipt ID",
        "Shipment",
        "SKU",
        "Received/accepted/rejected qty",
        "UOM",
        "Date"
      ],
      "match": "Compare packing and delivered quantities; flag shortages.",
      "services": [
        "warehouse",
        "quality",
        "purchase"
      ],
      "sources": [],
      "layout": "Commercial WMS layout"
    },
    {
      "id": "pod",
      "category": "Warehouse & quality",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Proof of delivery",
      "owner": "Carrier / receiver",
      "why": "Records handover and delivery exceptions, independent of warehouse acceptance.",
      "fields": [
        "Delivery ID",
        "BOL/shipment",
        "Time",
        "Receiver acknowledgement",
        "Exceptions"
      ],
      "match": "Compare delivery with physical receipt; do not infer acceptance.",
      "services": [
        "logistics",
        "warehouse",
        "audit"
      ],
      "sources": [],
      "layout": "Commercial carrier layout"
    },
    {
      "id": "quality",
      "category": "Warehouse & quality",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Inspection / nonconformance report",
      "owner": "Quality team / inspector",
      "why": "Separates physical receipt from acceptance; supports claims and evidence review.",
      "fields": [
        "Lot/SKU",
        "Sample/inspection scope",
        "Accepted/rejected qty",
        "Defect",
        "Photos",
        "Approval"
      ],
      "match": "Link defects and dispositions; no automatic quality certification.",
      "services": [
        "quality",
        "warehouse",
        "suppliers",
        "audit"
      ],
      "sources": [],
      "layout": "Commercial QMS layout"
    },
    {
      "id": "dn",
      "category": "Finance",
      "direction": "Import",
      "status": "Current",
      "form": "DN (electronic)",
      "title": "CARM daily notice",
      "owner": "CBSA / CARM",
      "why": "Shows activity posted to account; supports matching declaration events.",
      "fields": [
        "Account",
        "Date",
        "Transaction/reference",
        "Debit/credit",
        "Amount"
      ],
      "match": "Match CAD versions and activity; do not double count.",
      "services": [
        "finance",
        "cost",
        "audit"
      ],
      "sources": [
        "soa",
        "eccrd"
      ],
      "layout": "Official electronic record"
    },
    {
      "id": "soa",
      "category": "Finance",
      "direction": "Import",
      "status": "Current",
      "form": "SOA (electronic)",
      "title": "CARM statement of account",
      "owner": "CBSA / CARM",
      "why": "Monthly account statement; supports balance reconciliation, not the line-level goods declaration.",
      "fields": [
        "Account",
        "Period",
        "Transactions",
        "Credits/debits",
        "Balance/due date"
      ],
      "match": "Reconcile ledger and DN with statement balances.",
      "services": [
        "finance",
        "cost",
        "audit"
      ],
      "sources": [
        "soa",
        "eccrd"
      ],
      "layout": "Official electronic statement"
    },
    {
      "id": "815",
      "category": "Finance",
      "direction": "Import",
      "status": "Conditional",
      "form": "BSF815",
      "title": "EDI daily notice / statement application",
      "owner": "Importer / CBSA",
      "why": "Enables applicable electronic delivery; is not the statement itself.",
      "fields": [
        "Account and contact",
        "EDI/provider details",
        "Requested service"
      ],
      "match": "Track provisioning separately from transaction evidence.",
      "services": [
        "finance",
        "audit"
      ],
      "sources": [
        "815",
        "soa"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "broker",
      "category": "Finance",
      "direction": "Import",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Customs broker invoice",
      "owner": "Broker",
      "why": "Separates broker services, disbursements and taxes; prevents double-counting CAD charges.",
      "fields": [
        "Invoice ID",
        "CAD/CCN",
        "Fees",
        "Disbursements",
        "Taxes",
        "Total/currency"
      ],
      "match": "Compare fee agreement and CAD/SOA entries; deduplicate disbursements.",
      "services": [
        "finance",
        "cost",
        "customs"
      ],
      "sources": [],
      "layout": "Commercial broker layout"
    },
    {
      "id": "ledger",
      "category": "Finance",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "AP/AR ledger and payment evidence",
      "owner": "Customer finance team",
      "why": "Closes payable/receivable matching and exposes duplicate invoices and unapplied payments.",
      "fields": [
        "Vendor/customer ID",
        "Invoice ID",
        "Posting date",
        "Currency",
        "Amount",
        "Payment reference"
      ],
      "match": "Read-only ledger ↔ invoice ↔ payment; no bank or posting access by default.",
      "services": [
        "finance",
        "cost",
        "audit"
      ],
      "sources": [],
      "layout": "Commercial accounting layout"
    },
    {
      "id": "retention",
      "category": "Finance",
      "direction": "Import",
      "status": "Conditional",
      "form": "BSF900",
      "title": "Application to keep records at another location",
      "owner": "Importer / CBSA",
      "why": "Specific approval for alternate record location; not a substitute for record retention.",
      "fields": [
        "Importer",
        "Record location",
        "Contact",
        "Authorization"
      ],
      "match": "Record approval and retention location; statutory review.",
      "services": [
        "audit"
      ],
      "sources": [
        "900",
        "retention"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "adj",
      "category": "Customs",
      "direction": "Import",
      "status": "Current",
      "form": "CAD correction / adjustment",
      "title": "CARM declaration amendment",
      "owner": "Authorized importer / broker",
      "why": "Tracks changes and reasons; correction before payment due date differs from later adjustment.",
      "fields": [
        "Transaction",
        "Version",
        "Reason",
        "Changed line/value",
        "Approval",
        "Date"
      ],
      "match": "Keep prior version and changed totals; route to broker.",
      "services": [
        "customs",
        "finance",
        "audit"
      ],
      "sources": [
        "adj",
        "correction"
      ],
      "layout": "Electronic workflow"
    },
    {
      "id": "b3",
      "category": "Legacy & special",
      "direction": "Import",
      "status": "Legacy",
      "form": "B3-3 (B3)",
      "title": "Canada Customs Coding Form",
      "owner": "Historical broker / importer",
      "why": "Historical pre-CARM accounting evidence; not current routine CAD.",
      "fields": [
        "Transaction",
        "Importer",
        "Tariff lines",
        "Value/duty",
        "Tax"
      ],
      "match": "Archive and cross-reference historical transactions; do not generate as new declaration.",
      "services": [
        "customs",
        "finance",
        "audit"
      ],
      "sources": [
        "adj",
        "cad"
      ],
      "layout": "Historical form reference"
    },
    {
      "id": "b2",
      "category": "Legacy & special",
      "direction": "Import",
      "status": "Legacy",
      "form": "B2",
      "title": "Canada Customs Adjustment Request",
      "owner": "Historical broker / importer",
      "why": "Historical adjustment evidence; current transactions use CAD amendment workflow.",
      "fields": [
        "Original transaction",
        "Adjustment reason",
        "Changed amounts",
        "Decision"
      ],
      "match": "Preserve historical versions and reconcile older records.",
      "services": [
        "customs",
        "finance",
        "audit"
      ],
      "sources": [
        "adj"
      ],
      "layout": "Historical form reference"
    },
    {
      "id": "b232",
      "category": "Legacy & special",
      "direction": "Import",
      "status": "Legacy",
      "form": "B232",
      "title": "NAFTA certificate of origin",
      "owner": "Historical certifier",
      "why": "NAFTA-era document, not a prescribed CUSMA certificate.",
      "fields": [
        "Exporter",
        "Producer",
        "Importer",
        "Goods",
        "Origin criterion",
        "Period"
      ],
      "match": "Archive if applicable to historical file; use current origin evidence for new goods.",
      "services": [
        "suppliers",
        "customs",
        "audit"
      ],
      "sources": [
        "cusma",
        "origin"
      ],
      "layout": "Historical form reference"
    },
    {
      "id": "cers",
      "category": "Export",
      "direction": "Export",
      "status": "Current",
      "form": "CERS electronic declaration",
      "title": "Canadian Export Reporting System declaration",
      "owner": "Exporter / service provider",
      "why": "Export reporting is separate from CARM; required when rules apply.",
      "fields": [
        "Exporter BN15",
        "Destination",
        "Export date/mode",
        "Goods",
        "8-digit export classification",
        "Value/currency",
        "Proof of report"
      ],
      "match": "Link proof of report with invoice, packing list and transport record.",
      "services": [
        "customs",
        "documents",
        "logistics",
        "audit"
      ],
      "sources": [
        "export",
        "statcan",
        "eccrd"
      ],
      "layout": "Electronic declaration; memo appendix"
    },
    {
      "id": "831",
      "category": "Export",
      "direction": "Export",
      "status": "Conditional",
      "form": "BSF831",
      "title": "Exporter reporting application",
      "owner": "Exporter / CBSA",
      "why": "Enrollment/application for reporting; not proof that a shipment was reported.",
      "fields": [
        "Exporter BN15",
        "Contact",
        "Reporting details",
        "Signature"
      ],
      "match": "Track onboarding status separately from export records.",
      "services": [
        "customs",
        "audit"
      ],
      "sources": [
        "831",
        "export"
      ],
      "layout": "Official blank form"
    },
    {
      "id": "ndr",
      "category": "Export",
      "direction": "Export",
      "status": "Conditional",
      "form": "NDR codes",
      "title": "No declaration required evidence",
      "owner": "Exporter",
      "why": "Used only if an applicable exemption is supported; restrictions can override assumptions.",
      "fields": [
        "NDR code",
        "Destination",
        "Value",
        "Goods restrictions",
        "Evidence",
        "Approval"
      ],
      "match": "Keep rationale and source evidence; authorized review.",
      "services": [
        "customs",
        "documents",
        "audit"
      ],
      "sources": [
        "ndr",
        "export"
      ],
      "layout": "Code list / carrier instruction"
    },
    {
      "id": "b13",
      "category": "Legacy & special",
      "direction": "Export",
      "status": "Legacy",
      "form": "B13A",
      "title": "Export declaration (paper)",
      "owner": "Historical exporter",
      "why": "Legacy paper declaration; ordinary export reporting now electronic.",
      "fields": [
        "Export date",
        "Exporter",
        "Goods",
        "Destination",
        "Value"
      ],
      "match": "Archive older files; use current reporting evidence for new exports.",
      "services": [
        "customs",
        "audit"
      ],
      "sources": [
        "export",
        "b13"
      ],
      "layout": "Historical form reference"
    },
    {
      "id": "supplier",
      "category": "Commercial",
      "direction": "Both",
      "status": "Commercial",
      "form": "No universal form number",
      "title": "Supplier master / qualification certificate",
      "owner": "Procurement / supplier",
      "why": "Establishes approved supplier identity and product evidence before ordering.",
      "fields": [
        "Supplier ID",
        "Legal name",
        "Certificate scope",
        "Expiry",
        "Approval status"
      ],
      "match": "Compare certificate scope, issuer and expiration; do not assume approval.",
      "services": [
        "suppliers",
        "quality",
        "audit"
      ],
      "sources": [],
      "layout": "Commercial supplier layout"
    }
  ],
  "codes": [
    {
      "title": "CAD types",
      "description": "AB release-first; C accounting and release; F courier low-value; TT customs self-assessment; V voluntary declaration; 10/13/20/21/30 warehouse transactions. Historical types must be checked against the memo.",
      "sources": [
        "cad"
      ]
    },
    {
      "title": "Tariff treatment",
      "description": "002 MFN; 003 General; 008 LDCT; 009 GPT; 010 United States; 011 Mexico; 031 CETA; 033 CPTPT; 034 UK. Preserve leading zeros. Eligibility depends on actual origin, proof and effective date.",
      "sources": [
        "cad",
        "tariff",
        "origin"
      ]
    },
    {
      "title": "Value for duty codes",
      "description": "First significant digit 1 unrelated or 2 related; second 3 unadjusted transaction value, 4 adjusted, 5 identical, 6 similar, 7 deductive, 8 computed, 9 residual. Use official code formatting and broker review.",
      "sources": [
        "cad",
        "valuation"
      ]
    },
    {
      "title": "Identifiers and classification",
      "description": "Import HS classification 10 digits: international HS6 + Canadian tariff item + statistical suffix; CERS export classification 8 digits. CAD transaction 14 numeric digits; CCN 5–25 characters including carrier prefix. BN15 = BN9 + RM + four digits. Store as strings.",
      "sources": [
        "cad",
        "tariff",
        "statcan",
        "cargo"
      ]
    },
    {
      "title": "NDR examples",
      "description": "1 nonrestricted goods for US consumption excluding trains; 2 nonrestricted commercial goods under CAD 2,000; 4 ATA temporary; 5 certain re-exports with permit/carnet; 10 qualifying repair/return; 14 qualifying return within 12 months; 16 approved special cases. Check official conditions.",
      "sources": [
        "ndr",
        "export"
      ]
    },
    {
      "title": "D17-1-10 appendices A–J",
      "description": "A coding and sample CADs; B units of measure; C metric conversion; D US port of exit; E currency; F country; G US state; H tariff treatment; I CLVS undelivered goods exported/destroyed; J exception BSF946. Use current headings/tables; do not infer a code from a similar label.",
      "sources": [
        "cad"
      ]
    },
    {
      "title": "ECCRD message specifications",
      "description": "Chapters 1–4 cargo modes; 7 highway portal; 23 IID; 24 DN/SOA; 25 CERS; 26 CAD EDI. Provider authorization and exact published schema/version required. No live API integration implied.",
      "sources": [
        "eccrd"
      ]
    },
    {
      "title": "Trade remedies and tariff effective date",
      "description": "Check latest tariff edition T2026-3 effective Dec 1 2026 and SIMA measures in force. HS alone cannot determine SIMA scope or duty. No static tax-rate engine.",
      "sources": [
        "tariff",
        "sima"
      ]
    },
    {
      "title": "Printed BSF946 field crosswalk",
      "description": "1 type; 4 CAD transaction; 5 office; 6 mode; 7 release date; 8 gross weight; 9 carrier; 11 importer BN15; 13 broker BN15; 15 CCN; 36 vendor; 38 invoice; 40 currency; 41 PO; 56 line; 58 classification; 60 description; 61 quantity; 62 UOM; 65 origin; 67 export country; 70 tariff treatment; 71 tariff code; 77 exchange rate; 78 value for duty; 78a valuation code; 81 permit; 82 duty; 89 value for tax; 90 GST; 113 total VFD; 129 total duties/taxes/interest. These are printed exception-form numbers, not CAD sample sequence numbers.",
      "sources": [
        "946",
        "cad"
      ]
    },
    {
      "title": "CAD Appendix A reference numbers",
      "description": "Separate numbering: 15 transaction, 21 CCN, 24 invoice, 34 classification, 36 description, 39 conversion value, 40 currency, 41 exchange rate, 42 origin, 46 tariff treatment, 47 special tariff, 48 VFD code, 49 value for duty, 61 customs duty. Validate against applicable CAD type and exact version.",
      "sources": [
        "cad",
        "cadpdf"
      ]
    }
  ]
};
// The master register is a second view of the same authoritative reference records.
const MASTER_TRADE_GROUPS = [["Customs and import documents",["cad-c","cad-other","exception","ci1","aci","a8","release","adj","retention","temp","e29","k11"]],["Purchasing and supplier documents",["po","invoice","packing","supplier"]],["Transportation and logistics documents",["bol","awb","quote","pod"]],["Warehouse and quality documents",["grn","quality"]],["Finance and reconciliation documents",["dn","soa","815","broker","ledger"]],["Certificates, licences and regulatory documents",["origin","permit","food","wood","medical","cites","vehicle"]],["Export documents",["cers","831","ndr"]],["Historical documents",["b3","b2","b232","b13"]]];
const MASTER_TRADE_ALIASES = {"po":"PO / SO","invoice":"CI","packing":"PL","supplier":"SM / SQ","bol":"BOL","awb":"AWB","quote":"FQ / FI","pod":"POD","grn":"GRN","quality":"IR / NCR","broker":"BI","ledger":"AP / AR"};
function masterTradeRows(records) {
 const byId=new Map(records.map(r=>[r.id,r]));
 let number=0;
 return MASTER_TRADE_GROUPS.flatMap(([group,ids])=>ids.map(id=>{
  const r=byId.get(id);if(!r)throw new Error('Unknown master trade document '+id);
  return {...r,number:++number,group,code:MASTER_TRADE_ALIASES[id]||r.form,alias:Object.hasOwn(MASTER_TRADE_ALIASES,id)};
 }));
}
function filterMasterTradeRows(rows,{query='',group='All',status='All',direction='All'}={}) {
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return rows.filter(r=>(group==='All'||r.group===group)&&(status==='All'||r.status===status)&&(direction==='All'||r.direction===direction||r.direction==='Both')&&words.every(w=>[r.code,r.form,r.title,r.why,r.group,r.status,r.direction].join(' ').toLowerCase().includes(w)));
}
function masterTradeRegister(onBack){
 const all=masterTradeRows(TRADE_KB.records);
 const search=el('input');search.type='search';search.placeholder='Search document code, name or description';search.setAttribute('aria-label','Search master document register');
 const select=(label,values)=>{const s=el('select');s.setAttribute('aria-label',label);for(const value of ['All',...values]){const o=el('option',value);o.value=value;s.append(o)}return s};
 const group=select('Master document group',MASTER_TRADE_GROUPS.map(g=>g[0])),direction=select('Master trade direction',['Import','Export']),status=select('Master document status',['Current','Conditional','Commercial','Legacy']);
 const results=el('div',undefined,'kb-master-results'),count=el('p',undefined,'muted');count.setAttribute('aria-live','polite');
 const sourceFor=r=>{if(!r.sources.length)return el('strong',r.code);const a=el('a',r.code);a.href=TRADE_KB.sources[r.sources[0]][1];a.target='_blank';a.rel='noopener noreferrer';a.title='Open official source / guidance';return a};
 const update=()=>{
  const rows=filterMasterTradeRows(all,{query:search.value,group:group.value,direction:direction.value,status:status.value});
  count.textContent=rows.length+' of '+all.length+' documents';
  results.replaceChildren();
  for(const [label] of MASTER_TRADE_GROUPS){
   const list=rows.filter(r=>r.group===label);if(!list.length)continue;
   const t=table(['#','Code / form','Document name','Description'],list.map(r=>[r.number,add(el('div'),sourceFor(r),...(r.alias?[el('small','Commercial abbreviation','muted')]:[])),add(el('div'),el('strong',r.title),el('small',r.status+' · '+r.direction,'muted')),r.why]));
   t.classList.add('kb-master-table');t.setAttribute('aria-label',label+' document register');
   results.append(add(el('section',undefined,'kb-master-group'),el('h3',label+' ('+list.length+')'),t));
  }
  if(!rows.length)results.append(el('p','No matching documents. Try another search or reset the filters.','notice'));
 };
 for(const input of [search,group,direction,status])input.addEventListener(input===search?'input':'change',update);
 const controls=add(el('div',undefined,'kb-controls'),fieldLabel('Search documents',search),fieldLabel('Group',group),fieldLabel('Direction',direction),fieldLabel('Status',status),button('Reset master filters',()=>{search.value='';group.value=direction.value=status.value='All';update()},'secondary'));
 const back=button('Back to trade knowledge bank',onBack,'secondary');
 const root=panel('Master document register',back,el('p','41 document types across eight groups. Government form codes link to their reference sources; commercial abbreviations are not government form numbers. Conditional and historical records are not automatically required. Research checked '+TRADE_KB.asOf+'.'),controls,count,results);
 update();return root;
}
function filterTradeKnowledge(records,{query='',direction='All',category='All',status='All'}={}){
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return records.filter(r=>(direction==='All'||r.direction===direction||r.direction==='Both')&&(category==='All'||r.category===category)&&(status==='All'||r.status===status)&&words.every(w=>[r.form,r.title,r.owner,r.why,r.match,r.layout,...r.fields,...r.services].join(' ').toLowerCase().includes(w)));
}
function knowledgeBank(){
 const sourceLink=id=>{const [name,url]=TRADE_KB.sources[id];const a=el('a',name);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
 const search=el('input');search.type='search';search.placeholder='Search BSF863, invoice, CCN, packing list…';search.setAttribute('aria-label','Search document register');
 const selector=(name,options)=>{const s=el('select');s.setAttribute('aria-label',name);for(const value of ['All',...options]){const o=el('option',value);o.value=value;s.append(o)}return s};
 const direction=selector('Trade direction',['Import','Export']),category=selector('Document category',[...new Set(TRADE_KB.records.map(r=>r.category))]),status=selector('Document status',[...new Set(TRADE_KB.records.map(r=>r.status))]);
 const grid=el('div',undefined,'kb-grid'),counter=el('p',undefined,'muted');
 const docCard=r=>{
  const detail=el('details',undefined,'kb-detail');
  const preview=add(el('div',undefined,'kb-paper'),el('strong',r.form),el('small',r.title),el('p','Field map only · not an official form','kb-watermark'));
  const cells=el('div',undefined,'kb-paper-fields');for(const f of r.fields)cells.append(add(el('div'),el('span',f),el('span','—','muted')));preview.append(cells);
  detail.append(el('summary','View field layout and source'),el('p',r.layout+' · illustrative field layout; use the linked original for exact formatting.','muted'),preview,el('h4','Reconciliation check'),el('p',r.match),el('h4','Service coverage'),el('p',r.services.map(id=>SERVICE_CATALOG.find(s=>s.id===id)?.title||id).join(' · ')),el('h4','Original / guidance'),...(r.sources.length?r.sources.map(id=>add(el('p'),sourceLink(id))):[el('p','Commercial format varies by issuer. Request original, read-only PDF or system export; no universal government template.','muted')]));
  return add(el('article',undefined,'kb-card'),add(el('div',undefined,'kb-meta'),el('span',r.status,'kb-tag'),el('small',r.direction+' · '+r.category)),el('h3',r.title),el('p',r.form,'kb-number'),el('p',r.owner,'muted'),el('p',r.why),detail);
 };
 const refresh=()=>{const records=filterTradeKnowledge(TRADE_KB.records,{query:search.value,direction:direction.value,category:category.value,status:status.value});counter.textContent=records.length+' of '+TRADE_KB.records.length+' document types';grid.replaceChildren(...records.map(docCard));if(!records.length)grid.append(el('p','No matching documents. Clear filters or try a form number.','muted'))};
 for(const control of [search,direction,category,status])control.addEventListener(control===search?'input':'change',refresh);
 const codes=el('div',undefined,'kb-code-list');for(const item of TRADE_KB.codes){const d=el('details',undefined,'kb-detail');d.append(el('summary',item.title),el('p',item.description),...item.sources.map(id=>add(el('p'),sourceLink(id))));codes.append(d)}
 const controls=add(el('div',undefined,'kb-controls'),fieldLabel('Search documents',search),fieldLabel('Direction',direction),fieldLabel('Category',category),fieldLabel('Status',status),button('Reset filters',()=>{search.value='';direction.value=category.value=status.value='All';refresh()},'secondary'));
 const originals=el('details',undefined,'kb-detail');originals.append(el('summary','CAD field maps and official CBSA examples'),el('p','Independent fictional ImportClose teaching diagrams, not official declarations or tariff guidance. For the original CBSA D17-1-10 Appendix A examples, follow the official PDF links.'));for(const [file,alt,page] of [['cad-field-map-overview.svg','Original fictional declaration overview field map',46],['cad-field-map-lines.svg','Original fictional commodity line field map',47]]){const img=el('img');img.src='/'+file;img.alt=alt;img.loading='lazy';img.width=960;img.height=720;const a=el('a','View official CBSA sample, page '+page+' (PDF)');a.href=TRADE_KB.sources.cadpdf[1].replace('#page=46','#page='+page);a.target='_blank';a.rel='noopener noreferrer';const fig=el('figure');const caption=el('figcaption');caption.append(el('p','Original educational field map — not an official form.'),a);fig.append(img,caption);originals.append(fig)}
 const top=panel('Canadian document and code library',el('p','Actual government form numbers, conditional documents, commercial evidence and legacy records. Research checked '+TRADE_KB.asOf+'. The linked originals—not this field-map preview—control.'),add(el('div',undefined,'kb-highlights'),...['BSF863 · CAD type C','BSF864 · other CAD types','CI1 · invoice support','B3/B2 · historical records'].map(t=>el('strong',t))),el('p','Educational reference only. No live customer data, declaration submission, automatic eligibility, duty calculation or legal advice. Product, route, date and authorization determine requirements.','notice'));
 const root=el('div',undefined,'trade-kb');
 const showCards=()=>{root.replaceChildren(top,panel('CAD education and official reference',originals),panel('Document register',controls,counter,grid),panel('Code dictionaries and annexes',codes));refresh()};
 const showMaster=()=>{root.replaceChildren(masterTradeRegister(()=>{showCards();top.querySelector('button').focus()}));root.querySelector('button').focus();root.scrollIntoView({block:'start',behavior:'instant'})};
 top.append(button('Open master document register',showMaster,'primary'));showCards();return root;
}
