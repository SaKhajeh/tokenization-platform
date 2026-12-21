# Turns the dashed company and guarantor blanks at the top of the fund's own templates into «fields» (demo bundle only).
import re, json
DASH = re.compile(r'-{5,}')
CO = [("پست الکترونیک", "پست الکترونیک شرکت"), ("تلفن همراه", "تلفن همراه مدیرعامل شرکت"), ("شماره تماس", "شماره تماس شرکت"), ("تلفن", "شماره تماس شرکت"),
      ("کدپستی", "کدپستی شرکت"), ("کد پستی", "کدپستی شرکت"), ("نشانی", "نشانی شرکت"), ("آدرس", "نشانی شرکت"), ("تاریخ تولد", "تاریخ تولد مدیرعامل شرکت"),
      ("کدملی", "کد ملی مدیرعامل شرکت"), ("کد ملی", "کد ملی مدیرعامل شرکت"), ("شناسنامه", "شماره شناسنامه مدیرعامل شرکت"), ("فرزند", "نام پدر مدیرعامل شرکت"),
      ("امضای آقای", "نام مدیرعامل شرکت"), ("امضای", "نام مدیرعامل شرکت"), ("شناسه ملی", "شناسه ملی شرکت"), ("شناسه‌ملی", "شناسه ملی شرکت"), ("شناسه ملي", "شناسه ملی شرکت"),
      ("کد اقتصادی", "کد اقتصادی شرکت"), ("شماره‌ثبت", "شماره ثبت شرکت"), ("شماره ثبت", "شماره ثبت شرکت"), ("به شماره", "شماره ثبت شرکت"), ("شرکت", "نام شرکت"), ("ب-", "نام شرکت"), ("ب ", "نام شرکت")]
GU = [("تماس", "شماره تماس ضامن {n}"), ("کدپستی", "کدپستی ضامن {n}"), ("کد پستی", "کدپستی ضامن {n}"), ("نشانی", "نشانی ضامن {n}"), ("کدملی", "کد ملی ضامن {n}"), ("کد ملی", "کد ملی ضامن {n}"),
      ("شناسنامه", "شماره شناسنامه ضامن {n}"), ("فرزند", "نام پدر ضامن {n}"), ("آقای", "نام ضامن {n}"), ("خانم", "نام ضامن {n}")]
def pick(before, table, n=None):
    best = None
    for k, f in table:
        p = before.replace("ـ", "").rfind(k)
        if p >= 0 and (best is None or p + len(k) > best[0]): best = (p + len(k), f)
    return best[1].format(n=n) if best else None
def apply(text):
    lines = text.split('\n'); guar = 0
    for i, l in enumerate(lines[:40]):
        s = l.strip()
        if not DASH.search(s): continue
        if "روزنامه" in s:
            lines[i] = DASH.sub("«شماره روزنامه رسمی»", l, count=1); continue
        m = re.match(r'^\s*(\d+)\s*[-.]?\s+', l)
        co = re.match(r'^\s*ب', l) is not None
        if not (m or co): continue
        n = int(m.group(1)) if m else None
        out, last = [], 0
        for d in DASH.finditer(l):
            before = l[last:d.start()].replace("ـ", "")
            if co and before.rstrip().endswith("("): f = None
            else: f = pick(before, GU, n) if m else pick(before, CO)
            out.append(l[last:d.start()] + (f"«{f}»" if f else d.group(0))); last = d.end()
        lines[i] = ''.join(out) + l[last:]
    return '\n'.join(lines)
s = open('templates.js').read(); arr = json.loads(s[len('window.TEMPLATES='):-2])
for t in arr:
    if t['id'] in ("fs", "gm", "gs", "ij", "ip", "ii", "vj", "vjn"):
        before = len(set(re.findall('«([^»]+)»', t['text']))); t['text'] = apply(t['text'])
        print(t['id'], before, '->', len(set(re.findall('«([^»]+)»', t['text']))))
open('templates.js', 'w').write('window.TEMPLATES=' + json.dumps(arr, ensure_ascii=False) + ';\n')
