#!/usr/bin/env python3
"""
Builds the contract templates the API fills (doc 10 C7): apps/api/assets/contracts/<id>.docx and manifest.json.

Input: the fund's Word files (not in the repository; anonymized, see doc 10) and the approved field text of each template
(docs/demo-services/templates.js — every blank there is a «field»). For each template the Word file's paragraphs are
aligned with the field text, and every blank in the Word file (dots, dashes, placeholder names) becomes its «field»,
kept inside a single run so that the API can fill it with a plain replacement and the formatting stays the fund's.

Run once after a template changes:
  python3 apps/api/scripts/contracts/build-templates.py <dir with the Word files>
The .doc debt-purchase template is converted with LibreOffice first.
"""
import difflib, io, json, os, re, shutil, subprocess, sys, tempfile, zipfile
from lxml import etree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
OUT = os.path.join(ROOT, "apps", "api", "assets", "contracts")
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
NS = {"w": W}
q = lambda t: f"{{{W}}}{t}"

# template id → source file (relative to the input directory); matched by the end of the path
SOURCES = {
    "fs": "14050615-v04-قرارداد خدمات مالی-داخلی -نام شرکت.docx",
    "gm": "14050311-v04-قرارداد صدور ضمانت نامه به دفعات-نام شرکت.docx",
    "gs": "14050311-v04-قرارداد صدور ضمانت نامه(تکی)-نام شرکت.docx",
    "debt": "14030515-v01-خرید دین-نام شرکت.doc",
    "ij": "14050311-v03-قرارداد جعاله-داخلی -نام شرکت.docx",
    "ip": "14050311-v02-قرارداد مشارکت مدنی-داخلی -نام شرکت.docx",
    "ii": "14030812-v01-قرارداد فروش اقساطی-داخلی -نام شرکت1.docx",
    "iq": "قرارداد قرض الحسنه داخلی - پیش نویس - نام شرکت.docx",
    "cj": "قرارداد جعاله خط اعتباری صندوق نوآوری - نام شرکت.docx",
    "cq": "قرارداد قرض الحسنه نمونه سازی خط اعتباری صندوق نوآوری - نام شرکت.docx",
    "vj": "14050311-v03-قرارداد جعاله-معاونت -نام شرکت.docx",
    "vjn": "14050311-v04-قرارداد جعاله بدون ضامن-معاونت -نام شرکت.docx",
    "vq": "14050311-v02-قرارداد تسهیلات قرض الحسنه(معاونت) -نام شرکت.docx",
    "vqn": "14050311-v02-قرارداد تسهیلات قرض الحسنه بدون ضامن(معاونت) -نام شرکت.docx",
}
FIELD = re.compile(r"«[^«»]+»")


def find(src_dirs, name):
    for d in src_dirs:
        for base, _, files in os.walk(d):
            if name in files:
                return os.path.join(base, name)
    raise SystemExit(f"missing source: {name}")


def to_docx(path, tmp):
    if path.endswith(".docx"):
        return path
    subprocess.run(["soffice", "--headless", "--convert-to", "docx", "--outdir", tmp, path], check=True, capture_output=True)
    return os.path.join(tmp, os.path.splitext(os.path.basename(path))[0] + ".docx")


def norm(s):
    """What a paragraph says without its blanks: used to pair Word paragraphs with field-text lines."""
    s = FIELD.sub("", s)
    s = re.sub(r"[.…\-ـ_/\s\u200c\u200f\u200e]+", "", s)
    return s.replace("ي", "ی").replace("ك", "ک")


def paragraph_runs(p):
    """The w:t nodes of a paragraph in order, with their text."""
    return [t for t in p.iter(q("t"))]


def apply_edit(ts, a, b, new):
    """Replaces characters [a, b) of the paragraph (across its w:t nodes) with `new`, placed in the node holding `a`."""
    pos = 0
    placed = False
    for t in ts:
        txt = t.text or ""
        s, e = pos, pos + len(txt)
        pos = e
        if e < a or s > b or (e == a and not (s == e == a)):
            if not (e == a and not placed and s < a):
                continue
        lo, hi = max(a, s) - s, min(b, e) - s
        if not placed and s <= a <= e:
            t.text = txt[:lo] + new + txt[hi:]
            placed = True
        else:
            t.text = txt[:lo] + txt[hi:]
        t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    if not placed and ts:
        ts[-1].text = (ts[-1].text or "") + new


def fieldize_paragraph(p, target):
    """Edits the paragraph so its text becomes `target` where target has fields; elsewhere the Word text is kept."""
    ts = paragraph_runs(p)
    text = "".join(t.text or "" for t in ts)
    if text == target:
        return
    ops = difflib.SequenceMatcher(None, text, target, autojunk=False).get_opcodes()
    edits, g = [], None
    for op, i1, i2, j1, j2 in ops:
        inside = target[:j1].count("«") > target[:j1].count("»")  # an equal piece in the middle of a field
        if op != "equal" or (g and inside):
            g = (g[0], i2, g[2], j2) if g else (i1, i2, j1, j2)
            continue
        if g:
            seg = target[g[2]:g[3]]
            if "«" in seg or "»" in seg:
                edits.append((g[0], g[1], seg))
            g = None
    if g:
        seg = target[g[2]:g[3]]
        if "«" in seg or "»" in seg:
            edits.append((g[0], g[1], seg))
    for a, b, seg in sorted(edits, key=lambda x: -x[0]):
        apply_edit(ts, a, b, seg)


def consolidate(p):
    """A «…» spread over several runs (from the Word file itself) is moved into the run where it starts."""
    ts = paragraph_runs(p)
    text = "".join(t.text or "" for t in ts)
    for m in reversed(list(FIELD.finditer(text))):
        apply_edit(ts, m.start(), m.end(), m.group(0))


HEADER = [(re.compile(r"(تاریخ\s*:?\s*)[.…]{3,}"), "«تاریخ قرارداد»"), (re.compile(r"(شماره\s*:?\s*)[.…]{3,}"), "«شماره قرارداد»"),
          (re.compile(r"(پیوست\s*:?\s*)[.…]{3,}"), "«پیوست»")]


def header_fields(tmp):
    """The number and date blanks in the page header (not in the field text) become the contract's number and date."""
    for part in os.listdir(os.path.join(tmp, "word")):
        if not re.match(r"(header|footer)\d*\.xml$", part):
            continue
        full = os.path.join(tmp, "word", part)
        doc = etree.parse(full)
        for p in doc.iter(q("p")):
            text = "".join(t.text or "" for t in paragraph_runs(p))
            target = text
            for rx, field in HEADER:
                target = rx.sub(lambda m: m.group(1) + field, target)
            if target != text:
                fieldize_paragraph(p, target)
            consolidate(p)
        doc.write(full, xml_declaration=True, encoding="UTF-8", standalone=True)
        # the box was drawn for a dotted line; «CT-1405-00001» and a full date need more width
        x = open(full, encoding="utf8").read()
        if "«شماره قرارداد»" in x:
            for w in ("986790", "986760", "1089660", "1089720"):
                x = x.replace(f'cx="{w}"', 'cx="1620000"')
            x = re.sub(r"width:(77\.7|77\.65|85\.8)pt", "width:127.5pt", x)
            open(full, "w", encoding="utf8").write(x)


# ------------------------------------------------------------------ blanks the approved field text missed
# A line is found by a regex on its text; every token of it (a «field» or a blank), in order, gets the given label
# ("=" keeps it). The token count must match exactly, or the build stops.
BLANK = r"[.…\-]{2,}(?:/[.…\-]{2,}){1,2}|[.…]{2,}|-{2,}|0{11}"
TOKEN = re.compile(r"«[^«»]+»|" + BLANK)


def person(role, extra=()):
    return [f"{x} {role}" for x in ("نام", "نام پدر", "شماره شناسنامه", "تاریخ تولد", "کد ملی", "تلفن همراه")] + list(extra)


CO = ["نام شرکت", "نوع شرکت", "شماره ثبت شرکت", "شناسه ملی شرکت", "نشانی شرکت", "کدپستی شرکت", "شماره تماس شرکت", "پست الکترونیک شرکت"]
GUAR = lambda n: [f"نام ضامن {n}", f"نام پدر ضامن {n}", f"کد ملی ضامن {n}", f"نشانی ضامن {n}", f"کدپستی ضامن {n}", f"شماره تماس ضامن {n}"]
QARD = [
    (r"^ماده 1-این قرارداد در تاریخ", ["تاریخ قرارداد"]),
    (r"^ب- 0{11}", CO + person("مدیرعامل شرکت") + person("عضو هیئت مدیره شرکت", ["سمت عضو هیئت مدیره شرکت"]) + ["شماره روزنامه رسمی", "تاریخ روزنامه رسمی"]),
    (r"^مدت این قرارداد از تاریخ", ["=", "تاریخ پایان", "مدت کل (ماه)"]),
    (r"^کل قرض‌الحسنه اعطایی", ["مبلغ تسهیلات (عدد)", "مبلغ تسهیلات (حروف)", "نرخ کارمزد", "تعداد اقساط", "تاریخ اولین قسط", "فاصله اقساط (ماه)"]),
    (r"^تبصره 2: .*فقره چک باز پرداخت", ["تعداد اقساط", "تعداد چک ضمانت", "مبلغ چک ضمانت 1", "مبلغ چک ضمانت 2"]),
]
QG = [(r"^1- آقای", GUAR(1)), (r"^2 آقای", GUAR(2))]
VPQ = [(r"^موضوع قرارداد عبارت است از عاملیت صندوق", ["عنوان طرح"])]
VJ_CO = CO + person("مدیرعامل شرکت") + person("رئیس هیئت مدیره شرکت") + person("نایب رئیس هیئت مدیره شرکت")
W_ = lambda *xs: [f"{x} وثیقه‌گذار" for x in xs]
WC = lambda *xs: [f"{x} شرکت وثیقه‌گذار" for x in xs]
LINES = {
    "fs": [(r"^این قرارداد، قرارداد پایه", ["سقف قرارداد (عدد)"]), (r"^9-۱- ضامن", ["سقف قرارداد (عدد)"])],
    "gm": [(r"^ب شرکت", ["=", "=", "=", "کد اقتصادی شرکت", "=", "=", "=", "نام مدیرعامل شرکت", "=", "=", "کد ملی مدیرعامل شرکت",
                          "نام نایب رئیس هیئت مدیره شرکت", "نام پدر نایب رئیس هیئت مدیره شرکت", "شماره شناسنامه نایب رئیس هیئت مدیره شرکت", "کد ملی نایب رئیس هیئت مدیره شرکت"])],
    "gs": [(r"^ب- شرکت", ["=", "=", "=", "کد اقتصادی شرکت", "=", "=", "نام مدیرعامل شرکت", "=", "=", "="]),
           (r"^ماده 3- موضوع این قرارداد", ["نام مضمون‌له", "شناسه ملی مضمون‌له"]),
           (r"^ماده 5- صندوق حسب درخواست", ["شماره نامه درخواست", "=", "=", "=", "=", "موضوع قرارداد پایه", "=", "=", "=", "="])],
    "ij": [(r"^تبصره 5: .*فقره چک باز پرداخت", ["=", "تعداد چک ضمانت 1", "مبلغ چک ضمانت 1", "تعداد چک ضمانت 2", "مبلغ چک ضمانت 2", "نام ضامن 1", "مبلغ سفته", "نام ضامن 2"])],
    "cj": [(r"^مدت انجام عمليات جعاله", ["=", "=", "=", "=", "تاریخ اولین پرداخت", "مدت کل (ماه)", "تاریخ شروع", "تاریخ پایان"])],
    "vj": [(r"^ب- «نام شرکت»", VJ_CO), (r"^تبصره 5: .*فقره چک باز پرداخت", ["=", "تعداد چک ضمانت", "=", "=", "=", "="])],
    "vjn": [(r"^ب- «نام شرکت»", VJ_CO), (r"^تبصره 5: .*فقره چک باز پرداخت", ["=", "تعداد چک ضمانت", "=", "="])],
    "iq": QARD + QG, "vq": QARD + QG + VPQ, "vqn": QARD + VPQ,
    "ii": [
        (r"^موضوع قرارداد عبارت است از فروش اقساطی", ["مورد معامله"]), (r"^-{20,}$", ["محل استقرار کالا"]),
        (r"^نوع و مقدار:", ["نوع و مقدار کالا"]), (r"^مشخصات:", ["مشخصات کالا"]),
        (r"^ماده 6- کل بهاي فروش", ["مبلغ فروش نقدی (عدد)", "مبلغ فروش نقدی (حروف)", "مبلغ فروش اقساطی (عدد)", "مبلغ فروش اقساطی (حروف)", "مبلغ پیش‌پرداخت (عدد)", "مبلغ پیش‌پرداخت (حروف)",
                                   "مبلغ باقی‌مانده (عدد)", "مبلغ باقی‌مانده (حروف)", "تعداد اقساط", "مبلغ قسط (عدد)", "مبلغ قسط (حروف)", "تاریخ اولین قسط", "مبلغ قسط (عدد)", "مبلغ قسط (حروف)", "فاصله اقساط (ماه)"]),
        (r"^\.{20,}$", ["شرح وثیقه"]),
        (r"^آقاي / خانم", W_("نام", "نام پدر", "تاریخ تولد", "شماره شناسنامه")), (r"^\.+ شماره سریال شناسنامه", W_("محل صدور شناسنامه", "شماره سریال شناسنامه", "کد ملی", "کدپستی")),
        (r"^نشانی\.+", W_("نشانی", "شماره تماس")), (r"^\.+ پست الکترونیک \.+", W_("تلفن همراه", "پست الکترونیک")),
        (r"^شرکت \.+ ثبت شده", WC("نام", "شماره ثبت", "محل ثبت")), (r"^\.+ شناسه ملی", WC("کد اقتصادی", "شناسه ملی", "نام صاحب امضای 1", "نام پدر صاحب امضای 1")),
        (r"^\.+تاریخ تولد", WC("شماره شناسنامه صاحب امضای 1", "تاریخ تولد صاحب امضای 1", "کد ملی صاحب امضای 1", "سمت صاحب امضای 1", "نام صاحب امضای 2", "نام پدر صاحب امضای 2")),
        (r"^شناسنامه \.+", WC("شماره شناسنامه صاحب امضای 2", "تاریخ تولد صاحب امضای 2", "کد ملی صاحب امضای 2", "سمت صاحب امضای 2")),
        (r"^\.+روزنامه رسمی", WC("شماره آگهی", "شماره روزنامه رسمی", "تاریخ روزنامه رسمی", "کدپستی")),
        (r"^\.+ شماره تماس ثابت", WC("نشانی", "شماره تماس", "تلفن همراه")), (r"^الکترونیک \.+", WC("پست الکترونیک")),
    ],
}
ROW_CELLS = ["مبلغ قسط (عدد)", "مبلغ قسط (حروف)", "روز", "ماه", "سال"]


def ptext_of(p):
    return "".join(t.text or "" for t in paragraph_runs(p))


def label_tokens(p, labels, where):
    text = ptext_of(p)
    toks = list(TOKEN.finditer(text))
    if len(toks) != len(labels):
        raise SystemExit(f"{where}: {len(toks)} blanks, {len(labels)} labels: {[m.group(0)[:20] for m in toks]}\n{text[:300]}")
    for m, l in reversed(list(zip(toks, labels))):
        if l != "=":
            apply_edit(paragraph_runs(p), m.start(), m.end(), f"«{l}»")


def label_blanks(tid, doc):
    for rx, labels in LINES.get(tid, []):
        hit = [p for p in doc.iter(q("p")) if re.search(rx, ptext_of(p).strip())]
        if len(hit) != 1:
            raise SystemExit(f"{tid}: {len(hit)} lines match {rx}")
        label_tokens(hit[0], labels, f"{tid} {rx}")
    if tid in ("vq", "vqn"):  # a stage left over from the contract the template was made from
        for p in doc.iter(q("p")):
            i = ptext_of(p).find("(مرحله دوم)")
            if i >= 0:
                apply_edit(paragraph_runs(p), i, i + len("(مرحله دوم)"), "(«مرحله طرح»)")
    if tid in ("iq", "vq", "vqn"):  # the instalment table
        for tr in doc.iter(q("tr")):
            cs = [p for c in cells(tr) for p in c.iter(q("p")) if re.fullmatch(BLANK, ptext_of(p).strip())]
            if len(cs) == 5:
                for p, l in zip(cs, ROW_CELLS):
                    label_tokens(p, [l], f"{tid} instalments")


def signature_strip(tid, tmp, labels):
    """The names over the signature lines at the foot of each page (company, its signatories, the guarantors)."""
    second = {"gm": "نام نایب رئیس هیئت مدیره شرکت", "iq": "نام عضو هیئت مدیره شرکت", "vq": "نام عضو هیئت مدیره شرکت", "vqn": "نام عضو هیئت مدیره شرکت"}.get(tid)
    for part in os.listdir(os.path.join(tmp, "word")):
        if not re.match(r"footer\d*\.xml$", part):
            continue
        full = os.path.join(tmp, "word", part)
        doc = etree.parse(full)
        names = ["نام شرکت", "نام مدیرعامل شرکت"] + ([second] if second else [])
        roles = ["«نوع شرکت»", "مدیرعامل", "«سمت عضو هیئت مدیره شرکت»"]
        guarantors, g = False, 0
        for p in doc.iter(q("p")):
            t = ptext_of(p).strip()
            if t == "ضامنین":
                guarantors = True
            blank = re.fullmatch(r"[.…]{4,}|-{4,}", t)
            if t in ("نام شرکت", "صاحب امضا") or (blank and not guarantors):
                if names:
                    apply_edit(paragraph_runs(p), 0, len(ptext_of(p)), f"«{names.pop(0)}»")
            elif blank:
                g += 1
                if f"نام ضامن {g}" in labels:
                    apply_edit(paragraph_runs(p), 0, len(ptext_of(p)), f"«نام ضامن {g}»")
            elif re.fullmatch(r"\([.…]{4,}\)", t):
                placed = (3 if second else 2) - len(names)
                apply_edit(paragraph_runs(p), 0, len(ptext_of(p)), f"({roles[max(0, placed - 1)]})")
        doc.write(full, xml_declaration=True, encoding="UTF-8", standalone=True)


SIGNATURE = re.compile(r"^[.…\s]+$")  # dotted lines to sign on, under the names


def left_over(doc):
    out = []
    for p in doc.iter(q("p")):
        t = FIELD.sub("", ptext_of(p)).strip()
        if SIGNATURE.match(t):
            continue
        if re.search(r"[.…]{6,}|-{3,}|(\.\.|--)/|0{9,}|\bمرحله دوم\b", t):
            out.append(t[:160])
    return out


def make_units(doc):
    """Paragraphs outside tables, and table rows (a row is one line of the field text: cells split by 2+ spaces)."""
    units, seen = [], set()
    for p in doc.iter(q("p")):
        tr = next((a for a in p.iterancestors(q("tr"))), None)
        if tr is None:
            units.append(("p", p))
        elif id(tr) not in seen:
            seen.add(id(tr))
            units.append(("tr", tr))
    return units


def cells(tr):
    return [c for c in tr if c.tag == q("tc")]


def cell_text(c):
    return " ".join("".join(t.text or "" for t in paragraph_runs(p)) for p in c.iter(q("p"))).strip()


def u_text(u):
    kind, el = u
    if kind == "p":
        return "".join(t.text or "" for t in paragraph_runs(el))
    return "  ".join(cell_text(c) for c in cells(el))


def fieldize_unit(u, target):
    kind, el = u
    if kind == "p":
        return fieldize_paragraph(el, target)
    cs, tg = cells(el), [x for x in re.split(r"\s{2,}", target.strip()) if x]
    present = set(FIELD.findall(" ".join(cell_text(c) for c in cs)))
    key = lambda x: re.sub(r"[.…\-ـ_/\s\u200c\u200f\u200e]+", "", x)
    i = j = 0
    while i < len(cs) and j < len(tg):
        ct = cell_text(cs[i])
        # a cell that already holds a «field» (or a blank cell, when the field is nowhere else in the row) keeps its own
        if FIELD.search(ct) or (not norm(ct) and set(FIELD.findall(tg[j])) & present):
            cn, tn = key(ct), key(tg[j])
        else:
            cn, tn = norm(ct), norm(tg[j])
        if cn == tn or (cn and tn and difflib.SequenceMatcher(None, cn, tn).ratio() >= 0.7):
            ps = [p for p in cs[i].iter(q("p"))]
            if len(ps) == 1 or not cn:
                p = ps[0]
                if not paragraph_runs(p):
                    r = etree.SubElement(p, q("r")); etree.SubElement(r, q("t"))
                fieldize_paragraph(p, tg[j])
            i += 1; j += 1
        elif not cn and "«" not in tg[j]:
            j += 1
        elif not cn:
            i += 1
        else:
            j += 1


def fields_in_runs(doc):
    """Every «field» must sit inside one w:t (the API fills by replacing text in the XML)."""
    bad = []
    for t in doc.iter(q("t")):
        s = t.text or ""
        if s.count("«") != s.count("»"):
            bad.append(s)
    return bad


COMMENT_PARTS = re.compile(r"^word/(comments[A-Za-z]*|people)\.xml$")


def scrub(tmp):
    """No personal data in the templates (doc 10): no comments or their authors, tracked changes accepted, no company."""
    for base, _, files in os.walk(tmp):
        for f in files:
            full = os.path.join(base, f)
            rel = os.path.relpath(full, tmp).replace(os.sep, "/")
            if COMMENT_PARTS.match(rel):
                os.remove(full)
    rels = os.path.join(tmp, "word", "_rels", "document.xml.rels")
    if os.path.exists(rels):
        x = open(rels, encoding="utf8").read()
        x = re.sub(r'<Relationship [^>]*Target="(comments[A-Za-z]*|people)\.xml"[^>]*/>', "", x)
        open(rels, "w", encoding="utf8").write(x)
    ct = os.path.join(tmp, "[Content_Types].xml")
    x = open(ct, encoding="utf8").read()
    x = re.sub(r'<Override [^>]*PartName="/word/(comments[A-Za-z]*|people)\.xml"[^>]*/>', "", x)
    open(ct, "w", encoding="utf8").write(x)
    for part in os.listdir(os.path.join(tmp, "word")):
        full = os.path.join(tmp, "word", part)
        if not part.endswith(".xml") or not os.path.isfile(full):
            continue
        doc = etree.parse(full)
        root = doc.getroot()
        for tag in ("commentRangeStart", "commentRangeEnd"):
            for e in list(root.iter(q(tag))):
                e.getparent().remove(e)
        for e in list(root.iter(q("commentReference"))):
            r = e.getparent()
            r.getparent().remove(r)
        for e in list(root.iter(q("del"))):
            e.getparent().remove(e)
        for e in list(root.iter(q("ins"))):
            parent, i = e.getparent(), e.getparent().index(e)
            for k, child in enumerate(list(e)):
                parent.insert(i + k, child)
            parent.remove(e)
        for tag in ("rPrChange", "pPrChange", "sectPrChange", "tblPrChange", "trPrChange", "tcPrChange"):
            for e in list(root.iter(q(tag))):
                e.getparent().remove(e)
        doc.write(full, xml_declaration=True, encoding="UTF-8", standalone=True)
    for name, pat in (("app.xml", r"<(Company|Manager)>[^<]*</\1>"), ("core.xml", r"<(dc:creator|cp:lastModifiedBy)>[^<]*</\1>")):
        f = os.path.join(tmp, "docProps", name)
        if os.path.exists(f):
            x = open(f, encoding="utf8").read()
            open(f, "w", encoding="utf8").write(re.sub(pat, lambda m: f"<{m.group(1)}></{m.group(1)}>", x))
    drop_leftovers(tmp)


def drop_leftovers(tmp):
    """The first page's picture and links to the companies the fund's originals were written for."""
    edit = lambda path, f: (lambda x: open(path, "w", encoding="utf8").write(f(x)))(open(path, encoding="utf8").read()) if os.path.exists(path) else None
    props = os.path.join(tmp, "docProps")
    for f in os.listdir(props) if os.path.isdir(props) else []:
        if f.startswith("thumbnail"):
            os.remove(os.path.join(props, f))
    edit(os.path.join(tmp, "_rels", ".rels"), lambda x: re.sub(r'<Relationship [^>]*thumbnail[^>]*/>', "", x))
    rels = os.path.join(tmp, "word", "_rels", "document.xml.rels")
    if not os.path.exists(rels):
        return
    links = [m for m in re.findall(r'<Relationship [^>]*/>', open(rels, encoding="utf8").read()) if 'TargetMode="External"' in m]
    edit(rels, lambda x: re.sub(r'<Relationship [^>]*TargetMode="External"[^>]*/>', "", x))
    for i in [re.search(r'\bId="([^"]+)"', m).group(1) for m in links]:
        edit(os.path.join(tmp, "word", "document.xml"), lambda x: re.sub(rf'<w:hyperlink [^>]*r:id="{i}"[^>]*>([\s\S]*?)</w:hyperlink>', r"\1", x))


def build(tid, src, lines):
    tmp = tempfile.mkdtemp()
    try:
        with zipfile.ZipFile(src) as z:
            z.extractall(tmp)
        scrub(tmp)
        merge = os.environ.get("MERGE_RUNS")
        if merge:
            subprocess.run([sys.executable, merge, tmp], check=True, capture_output=True)
        dpath = os.path.join(tmp, "word", "document.xml")
        doc = etree.parse(dpath)
        paras = [p for p in doc.iter(q("p"))]
        units = make_units(doc)
        utext = [u_text(u) for u in units]
        pi = [i for i, s in enumerate(utext) if norm(s)]
        li = [i for i, s in enumerate(lines) if norm(s)]
        sm = difflib.SequenceMatcher(None, [norm(utext[i]) for i in pi], [norm(lines[i]) for i in li], autojunk=False)
        paired = 0
        for op, a1, a2, b1, b2 in sm.get_opcodes():
            if op == "equal":
                for k in range(a2 - a1):
                    fieldize_unit(units[pi[a1 + k]], lines[li[b1 + k]])
                    paired += 1
            elif op == "replace":
                # pair by best similarity inside the block
                used = set()
                for a in range(a1, a2):
                    best, bj = 0.0, None
                    for b in range(b1, b2):
                        if b in used:
                            continue
                        r = difflib.SequenceMatcher(None, norm(utext[pi[a]]), norm(lines[li[b]]), autojunk=False).ratio()
                        if r > best:
                            best, bj = r, b
                    if bj is not None and best >= 0.6:
                        used.add(bj)
                        fieldize_unit(units[pi[a]], lines[li[bj]])
                        paired += 1
        for p in paras:
            consolidate(p)
        label_blanks(tid, doc)
        rest = left_over(doc)
        if rest:
            raise SystemExit(f"{tid}: blanks without a field: {rest}")
        header_fields(tmp)
        signature_strip(tid, tmp, {f[1:-1] for p in doc.iter(q("p")) for f in FIELD.findall(ptext_of(p))})
        doc.write(dpath, xml_declaration=True, encoding="UTF-8", standalone=True)
        bad = fields_in_runs(doc)
        out = os.path.join(OUT, f"{tid}.docx")
        if os.path.exists(out):
            os.remove(out)
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for base, _, files in os.walk(tmp):
                for f in sorted(files):
                    full = os.path.join(base, f)
                    z.write(full, os.path.relpath(full, tmp))
        final = ["".join(t.text or "" for t in paragraph_runs(p)) for p in doc.iter(q("p"))]
        extra = []
        for part in sorted(os.listdir(os.path.join(tmp, "word"))):
            if re.match(r"(header|footer)\d*\.xml$", part):
                hd = etree.parse(os.path.join(tmp, "word", part))
                extra += ["".join(t.text or "" for t in paragraph_runs(p)) for p in hd.iter(q("p"))]
        placed = FIELD.findall("\n".join(extra + final))
        wanted = FIELD.findall("\n".join(lines))
        missing = sorted(set(wanted) - set(placed))
        return {"paired": paired, "paragraphs": len(pi), "lines": len(li), "fields": list(dict.fromkeys(f[1:-1] for f in placed)),
                "missing": [m[1:-1] for m in missing], "split": bad, "text": "\n".join(s for s in final)}
    finally:
        shutil.rmtree(tmp)


def main():
    src_dirs = sys.argv[1:] or ["/home/claude/contracts-src", "/home/claude/contracts2/out"]
    tj = open(os.path.join(ROOT, "docs", "demo-services", "templates.js"), encoding="utf8").read()
    templates = json.loads(tj[tj.index("["): tj.rindex("]") + 1])
    os.makedirs(OUT, exist_ok=True)
    manifest = {}
    conv = tempfile.mkdtemp()
    for t in templates:
        tid = t["id"]
        src = to_docx(find(src_dirs, SOURCES[tid]), conv)
        r = build(tid, src, t["text"].split("\n"))
        manifest[tid] = {"title": t["title"], "version": t.get("version"), "fields": r["fields"], "text": r["text"]}
        print(f"{tid:5} paired {r['paired']}/{r['paragraphs']} paragraphs ({r['lines']} lines) · {len(r['fields'])} fields · missing {len(r['missing'])} {r['missing'][:6]} · split {len(r['split'])}")
    shutil.rmtree(conv)
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
