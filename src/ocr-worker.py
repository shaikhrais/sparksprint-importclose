"""W16 local synthetic-only OCR; fixed 1600x1400, one-page form template.
Real hostile-document parsing needs a separate sandbox/security assessment.
"""
import base64
import csv
import hashlib
import io
import json
import math
import os
import re
import resource
import subprocess
import sys
import warnings
from PIL import Image, ImageDraw, ImageFont

WIDTH, HEIGHT = 1600, 1400
MAX = 262144
MARKER = "IMPORTCLOSE FIXTURE SCAN"
LABELS = {
    "invoices": ["INVOICE ID", "LINE ID", "PO ID", "PO LINE ID", "SKU", "UOM", "INVOICE QUANTITY", "CURRENCY", "UNIT CAD", "LINE CAD"],
    "receipts": ["RECEIPT ID", "SHIPMENT ID", "SKU", "UOM", "RECEIVED QUANTITY", "DAMAGED QUANTITY", "ACCEPTED QUANTITY", "SIGNED POD"],
    "customs": ["CAD ID", "CAD VERSION", "SHIPMENT ID", "ACCOUNT REF", "DECLARED QUANTITY", "DECLARED CAD", "DUTY CAD", "TAX CAD", "CURRENCY", "ORIGIN EVIDENCE", "ORIGIN COUNTRY"],
}
warnings.filterwarnings("error")
resource.setrlimit(resource.RLIMIT_CPU, (15, 15))
resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024, 768 * 1024 * 1024))
Image.MAX_IMAGE_PIXELS = WIDTH * HEIGHT

def fail(code):
    raise ValueError(code)

def png_bytes(im):
    out = io.BytesIO()
    im.save(out, format="PNG", optimize=False)
    return out.getvalue()

def generate(dataset, fmt, values):
    labels = LABELS[dataset]
    if not isinstance(values, list) or len(values) != len(labels) or any(not isinstance(v, str) or len(v) > 26 or not v.isascii() or not re.fullmatch(r"[A-Za-z0-9 ._-]*", v) for v in values):
        fail("INVALID_SCAN_FIXTURE")
    im = Image.new("L", (WIDTH, HEIGHT), 255)
    draw = ImageDraw.Draw(im)
    font = ImageFont.truetype("DejaVuSansMono.ttf", 42)
    draw.text((40, 35), MARKER, font=font, fill=0)
    draw.text((40, 105), dataset.upper(), font=font, fill=0)
    for i, (label, value) in enumerate(zip(labels, values)):
        y = 220 + i * 95
        draw.text((40, y), label, font=font, fill=0)
        draw.text((800, y), value, font=font, fill=0)
    if fmt == "png":
        data = png_bytes(im)
    else:
        from reportlab.lib.utils import ImageReader
        from reportlab.pdfgen import canvas
        out = io.BytesIO()
        c = canvas.Canvas(out, pagesize=(800, 700), invariant=1, pageCompression=0)
        c.drawImage(ImageReader(im), 0, 0, width=800, height=700, mask=None)
        c.showPage()
        c.save()
        data = out.getvalue()
    if not 1 <= len(data) <= MAX:
        fail("SCAN_SIZE_LIMIT")
    return {"base64": base64.b64encode(data).decode("ascii")}

def image_from_raw(raw, fmt):
    if not 1 <= len(raw) <= MAX:
        fail("SCAN_SIZE_LIMIT")
    if fmt == "pdf":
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
            fail("PDF_SCAN_PAGE_LIMIT")
        page = reader.pages[0]
        if any(k in page for k in ["/Annots", "/AA"]) or float(page.mediabox.width) != 800 or float(page.mediabox.height) != 700 or page.rotation != 0:
            fail("PDF_SCAN_TEMPLATE")
        content = page.get("/Contents").get_object()
        if not hasattr(content, "get_data") or content.get("/Filter") or len(content.get_data()) > 8192 or page.extract_text().strip():
            fail("PDF_SCAN_TEMPLATE")
        # Only a single fixed-size embedded raster. No arbitrary PDF page rendering or OCR of hidden text.
        xobjects = page["/Resources"]["/XObject"].get_object()
        if len(xobjects) != 1:
            fail("PDF_SCAN_TEMPLATE")
        xo = next(iter(xobjects.values())).get_object()
        if xo.get("/Subtype") != "/Image" or int(xo.get("/Width", 0)) != WIDTH or int(xo.get("/Height", 0)) != HEIGHT or xo.get("/SMask") or xo.get("/Mask"):
            fail("PDF_SCAN_TEMPLATE")
        # ReportLab fixture uses this exact painting transform. Reject cropped/rotated/spoofed image layouts.
        # Parse page contents with pypdf; only safe graphics setup and one image draw are accepted.
        from pypdf.generic import ContentStream
        operations = ContentStream(content, reader).operations
        draws = [(operands, op) for operands, op in operations if op == b"Do"]
        if len(draws) != 1 or str(draws[0][0][0]) not in xobjects or any(op not in {b"cm",b"BT",b"ET",b"Tf",b"TL",b"q",b"Q",b"Do"} for _,op in operations):
            fail("PDF_SCAN_TEMPLATE")
        if [list(map(float, operands)) for operands,op in operations if op == b"cm"] != [[1,0,0,1,0,0],[800,0,0,700,0,0]]:
            fail("PDF_SCAN_TEMPLATE")
        images = list(page.images)
        if len(images) != 1:
            fail("PDF_SCAN_TEMPLATE")
        im = images[0].image
    else:
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            fail("PNG_SIGNATURE")
        im = Image.open(io.BytesIO(raw))
        if im.format != "PNG" or getattr(im, "n_frames", 1) != 1:
            fail("PNG_SCAN_TEMPLATE")
    if im is None or im.size != (WIDTH, HEIGHT) or im.mode not in ("L", "RGB"):
        fail("SCAN_DIMENSIONS_OR_MODE")
    return im.convert("L")

def ocr(dataset, fmt, raw):
    im = image_from_raw(raw, fmt)
    normalized = png_bytes(im)
    env = {"PATH": os.environ.get("PATH", ""), "LANG": "C.UTF-8", "OMP_THREAD_LIMIT": "1"}
    proc = subprocess.run(["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "6", "--dpi", "300", "tsv"],
                          input=normalized, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15, env=env, check=False)
    if proc.returncode != 0 or len(proc.stdout) > 524288:
        fail("OCR_ENGINE_FAILED")
    version = subprocess.run(["tesseract", "--version"], capture_output=True, timeout=3, env=env, check=True).stdout.decode().splitlines()[0]
    rows = list(csv.DictReader(io.StringIO(proc.stdout.decode("utf-8")), delimiter="\t"))
    if len(rows) > 1000:
        fail("OCR_WORD_LIMIT")
    header, regions = [], [[[], []] for _ in LABELS[dataset]]
    for word in rows:
        if word["level"] != "5" or not word["text"].strip():
            continue
        text = word["text"]
        x, y, w, h = (int(word[k]) for k in ["left", "top", "width", "height"])
        conf = float(word["conf"])
        if (not math.isfinite(conf) or not 0 <= conf <= 100 or len(text) > 128 or
            x < 0 or y < 0 or w <= 0 or h <= 0 or x+w > WIDTH or y+h > HEIGHT or word["page_num"] != "1"):
            fail("OCR_INVALID_WORD")
        item = {"text": text, "confidence": conf, "bbox": [x, y, w, h]}
        if y+h <= 190:
            header.append(item)
            continue
        idx = (y - 210) // 95
        if not 0 <= idx < len(regions) or y+h > 220+idx*95+75 or (x < 770 and x+w > 770):
            fail("OCR_OUTSIDE_TEMPLATE")
        regions[idx][0 if x+w <= 770 else 1].append(item)
    heading = " ".join(w["text"] for w in sorted(header, key=lambda t:(t["bbox"][1]//50,t["bbox"][0])))
    if heading != MARKER+" "+dataset.upper():
        fail("OCR_TEMPLATE_HEADING")
    fields = []
    for i, (label, pair) in enumerate(zip(LABELS[dataset], regions)):
        label_words, words = [sorted(items, key=lambda t: t["bbox"][0]) for items in pair]
        actual_label = " ".join(w["text"] for w in label_words)
        if actual_label != label:
            fail("OCR_TEMPLATE_LABEL")
        value = " ".join(w["text"] for w in words)
        # Preserve individual OCR words; never infer missing characters or normalize values silently.
        fields.append({"label": label, "text": value, "confidence": min((w["confidence"] for w in words), default=None),
                       "region":[780,210+i*95,800,85], "label_words":label_words, "words":words})
    return {"engine": version, "image_sha": hashlib.sha256(normalized).hexdigest(), "width": WIDTH, "height": HEIGHT, "fields": fields}

def main():
    raw = sys.stdin.buffer.read(1048577)
    if len(raw) > 1048576:
        fail("OCR_REQUEST_LIMIT")
    req = json.loads(raw)
    dataset, op, fmt = req.get("dataset"), req.get("op"), req.get("format")
    if req.get("fixture_only") is not True or dataset not in LABELS or fmt not in {"png", "pdf"}:
        fail("OCR_FIXTURE_ONLY")
    if op == "generate" and set(req) == {"fixture_only", "dataset", "op", "format", "values"}:
        return generate(dataset, fmt, req["values"])
    if op == "extract" and set(req) == {"fixture_only", "dataset", "op", "format", "base64"}:
        return ocr(dataset, fmt, base64.b64decode(req["base64"], validate=True))
    if op == "preview" and set(req) == {"fixture_only", "dataset", "op", "format", "base64"}:
        normalized = png_bytes(image_from_raw(base64.b64decode(req["base64"], validate=True), fmt))
        return {"base64": base64.b64encode(normalized).decode("ascii"), "image_sha": hashlib.sha256(normalized).hexdigest(), "width": WIDTH, "height": HEIGHT}
    fail("OCR_UNSUPPORTED_REQUEST")
try:
    print(json.dumps({"ok": True, **main()}, ensure_ascii=True))
except Exception as exc:
    msg = str(exc)
    print(json.dumps({"ok": False, "code": msg if re.fullmatch(r"[A-Z][A-Z_0-9]{2,79}", msg) else "OCR_PARSER_REJECTED"}))
    sys.exit(1)
