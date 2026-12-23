"""W15 local synthetic document parser/generator. No network, real uploads or shell.
Only controlled simple workbook and text-PDF templates; not a security sandbox.
"""
import base64
import io
import json
import re
import resource
import sys
import zipfile
import warnings

MAX_BYTES = 262144
MAX_ROWS = 1001
MAX_COLS = 80
MARK = "IMPORTCLOSE FIXTURE INVOICE V1"
END = "END FIXTURE INVOICE"
warnings.filterwarnings("error")
resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024, 768 * 1024 * 1024))

def fail(code):
    raise ValueError(code)

def check_table(rows):
    if not isinstance(rows, list) or not 2 <= len(rows) <= MAX_ROWS:
        fail("TABLE_ROW_LIMIT")
    if not isinstance(rows[0], list) or not 1 <= len(rows[0]) <= MAX_COLS:
        fail("TABLE_COLUMN_LIMIT")
    for row in rows:
        if not isinstance(row, list) or len(row) != len(rows[0]):
            fail("TABLE_ROW_WIDTH")
        for v in row:
            if not isinstance(v, str) or len(v) > 4096 or re.search(r"[\x00-\x1f\x7f]", v):
                fail("UNSUPPORTED_CELL")
    return rows

def xlsx_preflight(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        members = z.infolist()
        if not 1 <= len(members) <= 40 or len({m.filename for m in members}) != len(members):
            fail("XLSX_ARCHIVE_LIMIT")
        # Explicit one-worksheet, data-only OOXML part allowlist; no macro, drawing,
        # external data, embedded object or additional worksheet. Only XML files.
        allowed = {"[Content_Types].xml", "_rels/.rels", "docProps/app.xml", "docProps/core.xml",
                   "xl/theme/theme1.xml", "xl/styles.xml", "xl/workbook.xml",
                   "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/sharedStrings.xml"}
        if any(m.filename not in allowed or m.flag_bits & 1 or m.file_size > 1048576 or
               m.file_size > max(4096, m.compress_size * 100) for m in members):
            fail("XLSX_UNSUPPORTED_PART_OR_SIZE")
        if sum(m.file_size for m in members) > 2097152:
            fail("XLSX_EXPANDED_LIMIT")
        if not {"[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"} <= {m.filename for m in members}:
            fail("XLSX_MISSING_PART")
        for m in members:
            xml = z.read(m)
            # Reject alternate encodings/DTD/entity declarations before XML tooling.
            if b"\x00" in xml or re.search(rb"<!\s*(DOCTYPE|ENTITY)", xml, re.I):
                fail("XLSX_UNSAFE_XML")
            if m.filename.endswith(".rels") and re.search(rb"TargetMode\s*=\s*['\"]External['\"]", xml, re.I):
                fail("XLSX_EXTERNAL_LINK")
        # Parse only the small bounded sheet part for addresses and unsupported features
        # before openpyxl can create cells from large coordinates.
        from xml.etree import ElementTree as ET
        from openpyxl.utils.cell import coordinate_from_string, column_index_from_string
        root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        cell_count = 0
        for node in root.iter():
            tag = node.tag.rsplit("}", 1)[-1]
            if tag in {"mergeCells", "hyperlinks", "drawing", "legacyDrawing", "oleObjects", "extLst", "f"}:
                fail("XLSX_UNSUPPORTED_FEATURE")
            if tag in {"row", "col"} and node.attrib.get("hidden") in {"1", "true"}:
                fail("XLSX_HIDDEN_DATA")
            if tag == "row" and int(node.attrib.get("r", 0)) not in range(1, MAX_ROWS + 1):
                fail("XLSX_ROW_LIMIT")
            if tag == "c":
                cell_count += 1
                col, row = coordinate_from_string(node.attrib.get("r", ""))
                if row > MAX_ROWS or column_index_from_string(col) > MAX_COLS or cell_count > MAX_ROWS * MAX_COLS:
                    fail("XLSX_CELL_LIMIT")

def extract_xlsx(raw):
    if not raw.startswith(b"PK\x03\x04"):
        fail("XLSX_SIGNATURE")
    xlsx_preflight(raw)
    from openpyxl import load_workbook
    w = load_workbook(io.BytesIO(raw), read_only=False, data_only=False, keep_links=False, keep_vba=False)
    try:
        if w.sheetnames != ["Records"] or w.active.sheet_state != "visible" or w.defined_names:
            fail("XLSX_SHEET_TEMPLATE")
        s = w.active
        if s.max_row > MAX_ROWS or s.max_column > MAX_COLS:
            fail("XLSX_DIMENSION_LIMIT")
        if s.merged_cells.ranges or any(x.hidden for x in s.row_dimensions.values()) or any(x.hidden for x in s.column_dimensions.values()):
            fail("XLSX_HIDDEN_OR_MERGED")
        rows = []
        for row in s.iter_rows():
            values = []
            for c in row:
                if c.data_type in {"f", "e"} or c.hyperlink or c.comment:
                    fail("XLSX_ACTIVE_OR_ERROR_CELL")
                v = c.value
                if v is None:
                    values.append("")
                elif isinstance(v, str):
                    values.append(v)
                elif type(v) is int and abs(v) <= 9007199254740991 and c.number_format == "General":
                    values.append(str(v))
                else:
                    fail("XLSX_AMBIGUOUS_TYPED_CELL")
            rows.append(values)
        rows = check_table(rows)
        return {"table": rows, "locations": [{"sheet": "Records", "row": i} for i in range(2, len(rows)+1)]}
    finally:
        w.close()

def extract_pdf(raw):
    if not raw.startswith(b"%PDF-") or not raw.rstrip().endswith(b"%%EOF"):
        fail("PDF_SIGNATURE")
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(raw), strict=True)
    if reader.is_encrypted:
        fail("PDF_ENCRYPTED")
    root = reader.trailer["/Root"]
    if any(k in root for k in ["/OpenAction", "/AA", "/Names", "/AcroForm", "/Collection"]):
        fail("PDF_ACTIVE_OR_EMBEDDED")
    if len(reader.pages) != 1:
        fail("PDF_PAGE_TEMPLATE")
    page = reader.pages[0]
    if any(k in page for k in ["/Annots", "/AA"]):
        fail("PDF_ANNOTATION")
    # Restrict this fixture format to unfiltered small text streams. No image/OCR/object streams.
    resources = page.get("/Resources", {}).get_object()
    if resources.get("/XObject"):
        fail("PDF_IMAGE_OR_OBJECT_REVIEW")
    contents = page.get("/Contents").get_object()
    if not hasattr(contents, "get_data") or contents.get("/Filter"):
        fail("PDF_STREAM_TEMPLATE")
    if len(contents.get_data()) > MAX_BYTES:
        fail("PDF_STREAM_LIMIT")
    text = page.extract_text()
    lines = text.splitlines()
    if len(lines) < 4 or lines[0] != MARK or lines[-1] != END:
        fail("PDF_MANUAL_REVIEW_REQUIRED")
    rows = check_table([line.split(" | ") for line in lines[1:-1]])
    return {"table": rows, "locations": [{"page": 1, "text_line": i} for i in range(3, len(rows)+2)]}

def generate(fmt, rows):
    rows = check_table(rows)
    out = io.BytesIO()
    if fmt == "xlsx":
        from openpyxl import Workbook
        w = Workbook()
        w.active.title = "Records"
        for row in rows:
            # All fields written as text to retain identifiers and explicit decimal scale.
            w.active.append(row)
        w.save(out)
        w.close()
    else:
        from reportlab.pdfgen import canvas
        from reportlab.lib.pagesizes import landscape, legal
        doc = canvas.Canvas(out, pagesize=landscape(legal), pageCompression=0, invariant=1)
        doc.setFont("Courier", 8)
        y = 550
        for line in [MARK] + [" | ".join(row) for row in rows] + [END]:
            if y < 40 or len(line) > 180 or not line.isascii() or any(" | " in c for row in rows for c in row):
                fail("PDF_TEMPLATE_LIMIT")
            doc.drawString(20, y, line)
            y -= 16
        doc.showPage()
        doc.save()
    data = out.getvalue()
    if not 1 <= len(data) <= MAX_BYTES:
        fail("DOCUMENT_SIZE")
    return {"base64": base64.b64encode(data).decode("ascii")}

def main():
    payload = sys.stdin.buffer.read(1572865)
    if len(payload) > 1572864:
        fail("REQUEST_LIMIT")
    req = json.loads(payload)
    fmt, op = req.get("format"), req.get("op")
    if req.get("fixture_only") is not True or fmt not in {"xlsx", "pdf"}:
        fail("FIXTURE_ONLY")
    if op == "generate" and set(req) == {"fixture_only", "op", "format", "table"}:
        return generate(fmt, req["table"])
    if op == "extract" and set(req) == {"fixture_only", "op", "format", "base64"}:
        raw = base64.b64decode(req["base64"], validate=True)
        if not 1 <= len(raw) <= MAX_BYTES:
            fail("DOCUMENT_SIZE")
        return extract_xlsx(raw) if fmt == "xlsx" else extract_pdf(raw)
    fail("UNSUPPORTED_REQUEST")

try:
    print(json.dumps({"ok": True, **main()}, ensure_ascii=True))
except Exception as exc:
    # Do not emit extracted contents or third-party exception text into logs.
    msg = str(exc)
    print(json.dumps({"ok": False, "code": msg if re.fullmatch(r"[A-Z][A-Z_0-9]{2,79}", msg) else "PARSER_REJECTED"}))
    sys.exit(1)
