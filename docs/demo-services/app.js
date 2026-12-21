"use strict";
/* Demo of the services-and-contracts redesign (doc 09, 1405/09/30). Two real-styled apps in frames share one state:
   the company app (apps/web look) and the staff panel (apps/admin look). Money is bigint rials; dates are ISO and shown
   in Jalali through the real helpers (window.TP). Contract text comes from the anonymized templates (window.TEMPLATES). */
const T = window.TP;
const fa = (x) => T.toPersianDigits(String(x));
const en = (s) => T.fromPersianDigits(String(s ?? ""));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = (r) => T.formatMoney(BigInt(r));
const rial = (r) => T.formatMoney(BigInt(r), { unit: "rial", withUnit: false });
const short = (r) => { const t = Number(BigInt(r) / 10n); for (const [v, w] of [[1e12, "هزار میلیارد"], [1e9, "میلیارد"], [1e6, "میلیون"]]) if (Math.abs(t) >= v) { let x = (t / v).toFixed(t / v >= 100 ? 0 : 2); if (x.includes(".")) x = x.replace(/0+$/, "").replace(/\.$/, ""); return `${fa(x.replace(".", "٫"))} ${w} تومان`; } return money(r); };
const jd = (iso) => (iso ? fa(T.isoToJalali(iso)) : "—");
const tomanIn = (s) => { const d = en(s).replace(/[^\d]/g, ""); return d ? BigInt(d) * 10n : null; };
const jIn = (s) => { try { return T.jalaliToIso(en(s).trim()); } catch { return null; } };
const tIn = (r) => (r === null || r === undefined ? "" : fa(T.formatMoney(BigInt(r), { withUnit: false })));
const num = (s) => { const n = Number(en(s).replace(/[^\d.]/g, "")); return isFinite(n) ? n : 0; };
const pad3 = (n) => String(n).padStart(3, "0");
const addMonths = (iso, n) => { const [y, m, d] = T.isoToJalali(iso).split("/").map(Number); let mm = m - 1 + Math.round(n); const yy = y + Math.floor(mm / 12); mm = ((mm % 12) + 12) % 12 + 1; const max = mm <= 6 ? 31 : mm <= 11 ? 30 : 29; return T.jalaliToIso(`${yy}/${String(mm).padStart(2, "0")}/${String(Math.min(d, max)).padStart(2, "0")}`); };
const daysTo = (iso) => T.daysBetween(S.today, iso);
const WEEK = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];
const weekday = (iso) => WEEK[new Date(iso + "T12:00:00Z").getUTCDay()];

/* ------------------------------------------------------------------ Persian number words (for «… (حروف)» fields) */
function words(nIn) {
  let n = BigInt(nIn); if (n === 0n) return "صفر";
  const one = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"], teen = ["ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"];
  const ten = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"], hun = ["", "یکصد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"];
  const scale = ["", "هزار", "میلیون", "میلیارد", "هزار میلیارد"];
  const three = (x) => { const h = Math.floor(x / 100), r = x % 100, p = []; if (h) p.push(hun[h]); if (r >= 20) { p.push(ten[Math.floor(r / 10)]); if (r % 10) p.push(one[r % 10]); } else if (r >= 10) p.push(teen[r - 10]); else if (r) p.push(one[r]); return p.join(" و "); };
  const parts = []; let i = 0;
  while (n > 0n) { const g = Number(n % 1000n); if (g) parts.unshift(three(g) + (scale[i] ? " " + scale[i] : "")); n /= 1000n; i++; }
  return parts.join(" و ");
}

/* ------------------------------------------------------------------ fixed data */
const ROLES = {
  expert: { fa: "کارشناس اعتبارات", name: "نرگس کریمی" },
  committee: { fa: "دبیر کمیته‌ی اعتباری", name: "لیلا امینی" },
  fm: { fa: "مدیر صندوق", name: "مدیرعامل صندوق" },
  cmgr: { fa: "مدیر اعتبارات", name: "حمید صالحی" },
  finance: { fa: "کارشناس مالی", name: "امیر رستمی" },
  finmgr: { fa: "مدیر مالی", name: "مریم توکلی" },
};
const SVC = {
  debt: { fa: "خرید دین", p: "د", lead: "چک‌های مشتریان‌تان را پیش از سررسید به صندوق بفروشید و پولش را زودتر بگیرید." },
  internal: { fa: "تسهیلات داخلی صندوق", p: "ت", lead: "تسهیلات از منابع خود صندوق با جعاله، مشارکت مدنی، فروش اقساطی یا قرض‌الحسنه." },
  credit: { fa: "خط اعتباری صندوق نوآوری و شکوفایی", p: "خ", lead: "تسهیلات از خط اعتباری صندوق نوآوری و شکوفایی، فقط برای شرکت‌های دانش‌بنیان." },
  vp: { fa: "تسهیلات با معرفی‌نامه‌ی معاونت", p: "م", lead: "برای شرکت‌هایی که از معاونت علمی معرفی‌نامه گرفته‌اند؛ جعاله یا قرض‌الحسنه." },
  case: { fa: "پرونده‌ی اعتباری (تعیین حد)", p: "پ", lead: "حد اعتباری یک بار برای شرکت تعیین می‌شود و خدمات تأمین مالی و ضمانت‌نامه با آن باز می‌شوند." },
  guarantee: { fa: "ضمانت‌نامه", p: "ض", lead: "ضمانت‌نامه‌ی شرکت در مناقصه، حسن انجام کار یا پیش‌پرداخت؛ تکی یا به دفعات از یک سقف." },
};
const CONTRACT_TYPES = { internal: ["ij", "ip", "ii", "iq"], credit: ["cj", "cq"], vp: ["vj", "vjn", "vq", "vqn"] };
const TPL = Object.fromEntries(window.TEMPLATES.map((t) => [t.id, t]));
const STG = {
  casereview: { who: "expert", fa: "بررسی پرونده و پیشنهاد حد", co: "کارشناس اعتبارات پرونده را بررسی می‌کند و حد اعتباری را پیشنهاد می‌دهد." },
  casedecide: { who: "fm", fa: "تصمیم حد اعتباری", co: "مدیر صندوق درباره‌ی حد اعتباری تصمیم می‌گیرد." },
  needlimit: { who: "company", fa: "تعیین حد اعتباری", co: "برای ادامه، پرونده‌ی اعتباری شرکت باید تکمیل و حد اعتباری تعیین شود." },
  scoring: { who: "expert", fa: "اعتبارسنجی و پیشنهاد سقف", co: "کارشناس اعتبارات درخواست شما را بررسی می‌کند." },
  review: { who: "expert", fa: "بررسی کارشناس", co: "کارشناس اعتبارات درخواست شما را بررسی می‌کند." },
  committee: { who: "committee", fa: "تصمیم کمیته", co: "درخواست شما در کمیته‌ی اعتباری بررسی می‌شود." },
  rate: { who: "fm", fa: "تعیین نرخ ماهانه", co: "مدیر صندوق نرخ خرید دین را تعیین می‌کند." },
  cheques: { who: "company", fa: "بارگذاری چک‌ها", co: "تصویر و مشخصات چک‌ها را بارگذاری کنید." },
  chkreview: { who: "expert", fa: "بررسی چک‌ها", co: "کارشناس اعتبارات چک‌ها را بررسی می‌کند." },
  draft: { who: "expert", fa: "تکمیل قرارداد", co: "قرارداد در حال آماده‌سازی است." },
  approve: { who: "cmgr", fa: "تأیید قرارداد", co: "قرارداد در حال آماده‌سازی است." },
  sign: { who: "company", fa: "امضای دیجیتال", co: "قرارداد آماده است؛ آن را بخوانید و امضا کنید." },
  slots: { who: "expert", fa: "پیشنهاد زمان امضای حضوری", co: "کارشناس چند زمان برای امضای حضوری پیشنهاد می‌کند." },
  pick: { who: "company", fa: "انتخاب زمان امضای حضوری", co: "یکی از زمان‌های پیشنهادی را برای امضای حضوری انتخاب کنید." },
  physical: { who: "expert", fa: "امضای حضوری و تحویل تضامین", co: "در زمان انتخاب‌شده برای امضای حضوری و تحویل اصل تضامین به صندوق بیایید." },
  activate: { who: "fm", fa: "فعال‌سازی قرارداد دفعات", co: "مدیریت صندوق قرارداد دفعات را فعال می‌کند." },
  check: { who: "expert", fa: "کنترل با سقف ضمانت‌نامه‌ها", co: "کارشناس درخواست را با سقف ضمانت‌نامه‌ها کنترل می‌کند." },
  deposit: { who: "company", fa: "پرداخت سپرده و کارمزد", co: "سپرده و کارمزد ضمانت‌نامه را پرداخت کنید." },
  issue: { who: "expert", fa: "صدور ضمانت‌نامه", co: "ضمانت‌نامه در حال صدور است." },
  payorder: { who: "finance", fa: "صدور دستور پرداخت", co: "پرداخت در جریان است: کارشناس مالی دستور پرداخت را صادر می‌کند." },
  payok: { who: "finmgr", fa: "تأیید دستور پرداخت", co: "پرداخت در جریان است: مدیر مالی دستور پرداخت را تأیید می‌کند." },
  payexec: { who: "finance", fa: "واریز و ثبت رسید", co: "پرداخت در جریان است: واریز به حساب شما انجام می‌شود." },
  done: { who: null, fa: "پایان", co: "انجام شد." },
};
const PIPE = {
  case: ["casereview", "casedecide", "done"],
  debt: ["scoring", "committee", "rate", "cheques", "chkreview", "draft", "approve", "sign", "slots", "pick", "physical", "payorder", "payok", "payexec", "done"],
  facility: ["review", "committee", "draft", "approve", "sign", "slots", "pick", "physical", "payorder", "payok", "payexec", "done"],
  gsingle: ["review", "committee", "draft", "approve", "sign", "deposit", "issue", "done"],
  gfirst: ["review", "committee", "draft", "approve", "sign", "slots", "pick", "physical", "deposit", "issue", "done"],
  gnext: ["check", "deposit", "issue", "done"],
};
const COLL = ["چک ضمانت با ظهرنویسی ضامنین", "سفته", "ضامن (نفر)", "وثیقه‌ی ملکی", "طلا (گرم)", "ضمانت‌نامه‌ی بانکی", "سپرده‌ی نقدی"];
const GTYPES = ["شرکت در مناقصه", "حسن انجام کار", "پیش‌پرداخت"];

/* ------------------------------------------------------------------ state */
let S;
function fresh() {
  return {
    today: "2026-12-21", min: 9 * 60 + 5, view: "both", role: "expert", follow: true, sel: null, seq: 0, cseq: 47,
    org: {
      kb: false, trusted: false, user: "سارا", legal: "شرکت فناوران حسگر", bank: "بانک ملت · حساب ۰۱۲۳۴۵۶۷۸۹", iban: "IR12 0120 0000 0000 0123 4567 89",
      p: { "نام شرکت": "فناوران حسگر (سهامی خاص)", "شماره ثبت شرکت": "۵۴۳۲۱", "محل ثبت شرکت": "تهران", "شناسه ملی شرکت": "۱۴۰۰۸۸۷۷۶۶۵", "کد اقتصادی شرکت": "۴۱۱۴۵۶۷۸۹۱۲۳", "نشانی شرکت": "تهران، خیابان نمونه، پلاک ۱۲", "کدپستی شرکت": "۱۴۱۱۷۱۳۱۱۴", "شماره تماس شرکت": "۰۲۱-۸۸۰۰۰۰۰۰", "پست الکترونیک شرکت": "info@example.com", "نمابر شرکت": "۰۲۱-۸۸۰۰۰۰۰۱", "نام مدیرعامل شرکت": "سارا نمونه", "نام پدر مدیرعامل شرکت": "علی", "شماره شناسنامه مدیرعامل شرکت": "۱۲۳۴", "کد ملی مدیرعامل شرکت": "۰۰۱۲۳۴۵۶۷۸", "نام رئیس هیئت مدیره شرکت": "بهرام نمونه", "نام پدر رئیس هیئت مدیره شرکت": "حسن", "شماره شناسنامه رئیس هیئت مدیره شرکت": "۵۶۷۸", "کد ملی رئیس هیئت مدیره شرکت": "۰۰۸۷۶۵۴۳۲۱", "نام نایب رئیس هیئت مدیره شرکت": "مینا نمونه", "تاریخ تولد مدیرعامل شرکت": "۱۳۶۰/۰۴/۱۲", "تلفن همراه مدیرعامل شرکت": "۰۹۱۲۰۰۰۰۰۰۰", "شماره روزنامه رسمی": "۲۳۴۵۶", "تاریخ روزنامه رسمی": "۱۴۰۴/۰۵/۱۰" },
    },
    settings: {
      fund: { "نام صندوق": "صندوق پژوهش و فناوری (نمونه)", "شماره ثبت صندوق": "۳۲۱۰۰", "شناسه ملی صندوق": "۱۰۳۲۰۰۰۰۰۰۰", "کد اقتصادی صندوق": "۴۱۱۳۳۳۳۳۳۳۳۳", "نشانی صندوق": "تهران، خیابان نمونه‌ی صندوق، پلاک ۱", "کدپستی صندوق": "۱۴۱۵۵۵۵۵۵۵", "شماره تماس صندوق": "۰۲۱-۶۶۰۰۰۰۰۰", "نام مدیرعامل صندوق": "مدیرعامل نمونه", "نام پدر مدیرعامل صندوق": "محمد", "شماره شناسنامه مدیرعامل صندوق": "۹۸۷", "کد ملی مدیرعامل صندوق": "۰۰۴۴۴۴۴۴۴۴", "نام عضو هیئت مدیره صندوق": "عضو هیئت مدیره‌ی نمونه", "نام پدر عضو هیئت مدیره صندوق": "رضا", "شماره شناسنامه عضو هیئت مدیره صندوق": "۶۵۴", "کد ملی عضو هیئت مدیره صندوق": "۰۰۵۵۵۵۵۵۵۵", "نام داور": "داور نمونه", "نام پدر داور": "کاظم", "کد ملی داور": "۰۰۶۶۶۶۶۶۶۶", "شماره قرارداد خط اعتباری": "۰۰۰/ق/۱۴۰۲", "تاریخ قرارداد خط اعتباری": "۱۴۰۲/۰۸/۰۱" },
      rates: { penaltyDaily: "۲", qardLate: "۱۰", deposit: 10, depositAlt: 20, gfee: 2, debtRate: 3 },
    },
    limit: null, fw: [], reqs: [], cons: [], notes: [], reg: [], log: [], tickets: [], letters: [],
    co: { r: "home", id: null, ntab: "all", rtab: "req", sheet: null, gmode: "single" },
    st: { r: "dash", id: null, tab: "chq" },
  };
}
const now = () => { S.min += 7; const h = Math.floor(S.min / 60) % 24, m = S.min % 60; return { d: S.today, t: fa(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`) }; };
const logE = (who, text) => S.log.unshift({ who, text, at: now().t });
function notify(n) { S.notes.unshift({ id: ++S.seq, read: false, at: now(), kind: "info", ...n }); }
const R = (id) => S.reqs.find((r) => r.id === id);
const C = (id) => S.cons.find((c) => c.id === id);
const stage = (r) => r.pipe[r.si];
const who = (r) => STG[stage(r)].who;
const limitLeft = () => (S.limit ? S.limit.total - S.limit.used : 0n);
const fwOf = (kind) => S.fw.find((f) => f.kind === kind && f.status === "active");

/* ------------------------------------------------------------------ requests: the core actions (UI handlers call these) */
function newRequest(service, data, by = "شرکت") {
  const pipe = service === "case" ? PIPE.case : service === "debt" ? PIPE.debt : service === "guarantee" ? (data.gmode === "multi" ? (fwOf("guarantee") ? PIPE.gnext : PIPE.gfirst) : PIPE.gsingle) : PIPE.facility;
  const n = S.reqs.filter((r) => r.service === service).length + 1;
  const r = { id: "r" + ++S.seq, no: `${SVC[service].p}-${fa(1405)}-${fa(pad3(n))}`, service, pipe: [...pipe], si: 0, created: S.today, data, decision: null, cheques: [], cons: [], thread: [], hist: [{ at: now(), text: by === "شرکت" ? (service === "case" ? "پرونده‌ی اعتباری فرستاده شد" : "درخواست ثبت شد") : "معرفی‌نامه‌ی معاونت ثبت شد", who: by }] };
  S.reqs.unshift(r); S.sel = r.id;
  logE(by, by === "شرکت" ? `درخواست ${SVC[service].fa} ${r.no} را ثبت کرد` : `معرفی‌نامه‌ی ${fa(data.letter)} را برای شرکت ثبت کرد (${r.no})`);
  if (by === "شرکت") notify({ kind: "done", title: service === "case" ? "پرونده‌ی اعتباری فرستاده شد" : `درخواست ${SVC[service].fa} ثبت شد`, body: `شماره‌ی پیگیری ${r.no}. ${STG[stage(r)].co}`, link: ["req", r.id] });
  return r;
}
function advance(r, note, toStage) {
  const from = stage(r);
  // the company did what an action notice asked: the notice stays in the list but no longer asks
  if (STG[from].who === "company") for (const n of S.notes) if (n.kind === "action" && !n.done && n.link && (n.link[1] === r.id || r.cons.includes(n.link[1]))) { n.read = true; n.cta = null; n.done = true; }
  r.si = toStage ? r.pipe.indexOf(toStage) : r.si + 1;
  r.hist.push({ at: now(), text: note || `${STG[from].fa} انجام شد`, who: STG[from].who ? (STG[from].who === "company" ? "شرکت" : ROLES[STG[from].who].fa) : "" });
}
function message(r, from, text) {
  r.thread.push({ from, text, at: now(), who: from === "fund" ? ROLES[S.role]?.fa : "شرکت" });
  if (from === "fund") notify({ kind: "msg", title: `پیام کارشناس · ${SVC[r.service].fa}`, body: text, link: ["req", r.id] });
  logE(from === "fund" ? ROLES[S.role].fa : "شرکت", `پیام روی ${r.no}: «${text.slice(0, 40)}»`);
}
function doScoring(r, d) {
  r.scoring = d; advance(r, `سقف پیشنهادی ${short(d.ceiling)} برای کمیته فرستاده شد`);
  logE(ROLES.expert.fa, `برای ${r.no} سقف ${short(d.ceiling)} و حداکثر ${fa(d.months)} ماه پیشنهاد داد`);
}
function doReview(r, d) {
  r.review = d; advance(r, "بررسی کارشناس انجام و به کمیته فرستاده شد");
  logE(ROLES.expert.fa, `بررسی ${r.no} را تمام کرد و به کمیته فرستاد`);
}
function doCommittee(r, d) {
  if (d.limit) { S.limit = { total: d.limit, used: S.limit?.used ?? 0n, until: d.limitUntil }; }
  if (d.trusted) S.org.trusted = true;
  r.decision = d;
  const mk = (tpl, extra = {}) => { const c = { id: "c" + ++S.seq, no: `ق-${fa(1405)}-${fa(pad3(++S.cseq))}`, reqId: r.id, tpl, status: "draft", values: {}, versions: [], by: null, ...extra }; S.cons.push(c); r.cons.push(c.id); return c; };
  if (d.fw && !S.fw.some((f) => f.kind === d.fw.kind && f.status !== "closed")) {
    const fc = mk(d.fw.kind === "services" ? "fs" : "gm", { framework: true });
    S.fw.push({ id: "f" + ++S.seq, kind: d.fw.kind, ceiling: d.fw.ceiling, used: 0n, until: d.fw.until, conId: fc.id, status: "pending", draws: [] });
    r.pipe.splice(r.pipe.indexOf("physical") + 1, 0, "activate");
  }
  if (r.service === "debt") mk("debt");
  else if (r.service === "guarantee") { if (r.data.gmode === "single") mk("gs"); }
  else mk(d.tpl);
  advance(r, "مصوبه‌ی کمیته ثبت شد");
  logE(ROLES.committee.fa, `مصوبه‌ی ${r.no} را با رمز یک‌بار مصرف ثبت کرد`);
  if (r.service !== "debt") notify({ kind: "done", title: `کمیته با ${SVC[r.service].fa} موافقت کرد`, body: decisionLine(r), link: ["req", r.id] });
}
function doRate(r, rate) {
  r.decision.rate = rate; advance(r, `نرخ ${fa(rate)}٪ ماهانه تعیین شد`);
  logE(ROLES.fm.fa, `نرخ خرید دین ${r.no} را ${fa(rate)}٪ ماهانه تعیین کرد`);
  notify({ kind: "action", title: "شرایط خرید دین آماده است", body: `سقف ${short(r.decision.ceiling)}، نرخ ${fa(rate)}٪ ماهانه، حداکثر ${fa(r.decision.months)} ماه تا سررسید. حالا تصویر چک‌ها را بارگذاری کنید.`, link: ["req", r.id], cta: "بارگذاری چک‌ها" });
}
const price = (r, c) => { if (!c.due || !c.amount) return { days: 0, disc: 0n, price: c.amount || 0n }; const days = Math.max(0, daysTo(c.due)); const disc = (c.amount * BigInt(Math.round(r.decision.rate * 100)) * BigInt(days)) / (100n * 100n * 30n); return { days, disc, price: c.amount - disc }; };
function chequeTotals(r, onlyOk) {
  const list = r.cheques.filter((c) => c.status !== "out" && (!onlyOk || c.status === "ok"));
  let face = 0n, disc = 0n; for (const c of list) { const p = price(r, c); face += c.amount; disc += p.disc; }
  return { n: list.length, face, disc, price: face - disc };
}
function doSubmitCheques(r) {
  r.cheques.forEach((c) => { if (c.status === "fix" || c.status === "new") c.status = "sent"; });
  advance(r, `${fa(r.cheques.filter((c) => c.status === "sent").length)} چک برای بررسی فرستاده شد`);
  logE("شرکت", `چک‌های ${r.no} را فرستاد`);
}
function doReviewCheques(r) {
  const fix = r.cheques.filter((c) => c.status === "fix");
  if (fix.length) {
    advance(r, `${fa(fix.length)} چک برای اصلاح برگشت`, "cheques");
    notify({ kind: "action", title: `${fa(fix.length)} چک نیاز به اصلاح دارد`, body: fix.map((c) => `چک ${c.issuer}: ${c.reason}`).join(" · "), link: ["req", r.id], cta: "اصلاح چک‌ها" });
    logE(ROLES.expert.fa, `${fa(fix.length)} چک ${r.no} را برای اصلاح برگرداند`);
  } else {
    advance(r, "همه‌ی چک‌ها روشن شد");
    const t = chequeTotals(r, true);
    notify({ kind: "info", title: "چک‌ها تأیید شد", body: `${fa(t.n)} چک به ارزش اسمی ${short(t.face)} تأیید شد. قرارداد خرید دین در حال آماده‌سازی است.`, link: ["req", r.id] });
    logE(ROLES.expert.fa, `چک‌های ${r.no} را تأیید کرد`);
  }
}
function saveVersion(c) {
  const vals = {}; for (const f of fieldsOf(c)) vals[f.label] = f.value;
  c.versions.push({ v: c.versions.length + 1, at: now(), by: ROLES[S.role].name + " · " + ROLES[S.role].fa, vals });
  logE(ROLES[S.role].fa, `نسخه‌ی ${fa(c.versions.length)} قرارداد ${c.no} را در پرونده ذخیره کرد`);
}
function doSendForApproval(r) {
  r.cons.map(C).forEach((c) => { c.status = "review"; c.by = ROLES.expert.name; });
  advance(r, "قرارداد برای تأیید مدیر اعتبارات فرستاده شد");
  logE(ROLES.expert.fa, `قرارداد ${r.no} را برای تأیید فرستاد`);
}
function doApprove(r) {
  r.cons.map(C).forEach((c) => { c.status = "published"; c.approvedBy = ROLES.cmgr.name; });
  advance(r, "قرارداد تأیید و منتشر شد");
  logE(ROLES.cmgr.fa, `قرارداد ${r.no} را تأیید و منتشر کرد`);
  const n = r.cons.length;
  notify({ kind: "action", title: n > 1 ? `${fa(n)} قرارداد آماده‌ی امضای شماست` : `قرارداد ${SVC[r.service].fa} آماده‌ی امضای شماست`, body: "متن را بخوانید و امضای دیجیتال کنید. پس از آن برای امضای حضوری دعوت می‌شوید.", link: ["con", r.cons.find((id) => C(id).status === "published")], cta: "خواندن و امضا" });
}
function doReturnDraft(r, note) {
  r.cons.map(C).forEach((c) => (c.status = "draft"));
  advance(r, `برگشت برای اصلاح: ${note}`, "draft");
  logE(ROLES.cmgr.fa, `قرارداد ${r.no} را برای اصلاح برگرداند`);
}
function doSign(c) {
  c.status = "signed"; c.signedAt = now();
  const r = R(c.reqId);
  logE("شرکت", `قرارداد ${c.no} را امضای دیجیتال کرد`);
  if (r.cons.every((id) => C(id).status === "signed")) {
    advance(r, "همه‌ی قراردادها امضای دیجیتال شد");
    if (stage(r) === "slots") notify({ kind: "info", title: "امضای دیجیتال ثبت شد", body: "کارشناس به‌زودی چند زمان برای امضای حضوری پیشنهاد می‌کند تا یکی را انتخاب کنید.", link: ["req", r.id] });
    if (stage(r) === "deposit") notify({ kind: "action", title: "سپرده و کارمزد ضمانت‌نامه را بپردازید", body: gCostLine(r), link: ["req", r.id], cta: "پرداخت" });
  }
}
function drawdown(r, amount) {
  r.drawn = (r.drawn || 0n) + amount;
  if (S.limit) S.limit.used += amount;
  const f = r.service === "guarantee" ? fwOf("guarantee") : fwOf("services");
  if (f) { f.used += amount; f.draws.push({ reqId: r.id, amount, at: S.today }); }
}
function doPhysical(r) {
  r.cons.map(C).forEach((c) => (c.status = "final"));
  for (const c of r.cons.map(C)) if (c.framework) { const f = S.fw.find((x) => x.conId === c.id); if (f) f.status = "signed"; }
  const d = r.decision || {};
  if (r.service === "debt") {
    for (const ch of r.cheques.filter((x) => x.status === "ok")) S.reg.push({ kind: "cheque", role: "خریداری‌شده", reqId: r.id, issuer: ch.issuer, bank: ch.bank, due: ch.due, amount: ch.amount, status: "نزد صندوق" });
    drawdown(r, chequeTotals(r, true).face);
  } else if (r.service !== "guarantee") drawdown(r, d.amount || 0n);
  for (const k of d.coll || []) S.reg.push({ kind: "coll", role: "تضمین", reqId: r.id, issuer: k.type, amount: k.amount, status: "نزد صندوق" });
  advance(r, "امضای حضوری انجام و اصل تضامین تحویل شد");
  logE(ROLES.expert.fa, `امضای حضوری ${r.no} و تحویل تضامین را ثبت کرد`);
  notify({ kind: "done", title: "امضای حضوری ثبت شد", body: stage(r) === "activate" ? "قرارداد نهایی شد؛ مدیریت صندوق قرارداد دفعات را فعال می‌کند." : r.service === "guarantee" ? "قرارداد نهایی شد." : "قرارداد نهایی شد و پرداخت در جریان است.", link: ["req", r.id] });
}
const slotText = (s) => `${weekday(s.date)} ${jd(s.date)}، ساعت ${s.from} تا ${s.to}`;
function doSlots(r, slots) {
  r.slots = slots; advance(r, `${fa(slots.length)} زمان برای امضای حضوری پیشنهاد شد`);
  logE(ROLES.expert.fa, `برای ${r.no} ${fa(slots.length)} زمان امضای حضوری پیشنهاد داد`);
  notify({ kind: "action", title: "زمان امضای حضوری را انتخاب کنید", body: slots.map(slotText).join(" · "), link: ["req", r.id], cta: "انتخاب زمان" });
}
function doPick(r, i) {
  r.invite = r.slots[i]; advance(r, `زمان امضای حضوری: ${slotText(r.invite)}`);
  logE("شرکت", `زمان امضای حضوری ${r.no} را انتخاب کرد`);
  notify({ kind: "info", title: "زمان امضای حضوری ثبت شد", body: `${slotText(r.invite)}، ${S.settings.fund["نشانی صندوق"]}. اصل مدارک و تضامین را همراه بیاورید.`, link: ["req", r.id] });
}
function doActivate(r) {
  for (const c of r.cons.map(C)) if (c.framework) { const f = S.fw.find((x) => x.conId === c.id); if (!f) continue; f.status = "active"; f.activatedBy = ROLES.fm.name;
    if (r.drawn && f.kind === "services") { f.used += r.drawn; f.draws.push({ reqId: r.id, amount: r.drawn, at: S.today }); } }
  advance(r, "مدیریت صندوق قرارداد دفعات را فعال کرد");
  logE(ROLES.fm.fa, `قرارداد دفعات ${r.no} را فعال کرد`);
  const f = S.fw.find((x) => r.cons.includes(x.conId));
  notify({ kind: "done", title: "قرارداد دفعات فعال شد", body: `${f.kind === "services" ? "خدمات مالی به دفعات" : "ضمانت‌نامه به دفعات"} تا سقف ${short(f.ceiling)} تا ${jd(f.until)} فعال است. از این پس هر خدمت فقط با فرم درخواست و قرارداد اختصاصی انجام می‌شود.`, link: ["req", r.id] });
}
const gCost = (r) => { const a = r.data.amount, dep = r.decision?.depAlt ? S.settings.rates.depositAlt : S.settings.rates.deposit; const months = Math.max(1, Math.round(daysTo(r.data.due) / 30)); return { dep: (a * BigInt(dep)) / 100n, fee: r.decision?.depAlt ? 0n : (a * BigInt(Math.round(S.settings.rates.gfee * 100)) * BigInt(months)) / (100n * 100n * 12n), depPct: dep }; };
const gCostLine = (r) => { const g = gCost(r); return `سپرده‌ی ${fa(g.depPct)}٪: ${short(g.dep)}${g.fee ? ` · کارمزد: ${short(g.fee)}` : " · بدون کارمزد"}`; };
function doCheck(r) { advance(r, "با سقف ضمانت‌نامه‌ها کنترل شد"); logE(ROLES.expert.fa, `درخواست ${r.no} را با سقف کنترل کرد`); notify({ kind: "action", title: "سپرده و کارمزد ضمانت‌نامه را بپردازید", body: gCostLine(r), link: ["req", r.id], cta: "پرداخت" }); }
function doDeposit(r) { advance(r, "سپرده و کارمزد پرداخت شد"); logE("شرکت", `سپرده و کارمزد ${r.no} را پرداخت کرد`); }
function doIssue(r, gno) {
  r.gno = gno; drawdown(r, r.data.amount);
  S.reg.push({ kind: "guarantee", role: r.data.gtype, reqId: r.id, issuer: r.data.beneficiary, due: r.data.due, amount: r.data.amount, status: "صادر شد", no: gno });
  advance(r, `ضمانت‌نامه‌ی ${gno} صادر شد`); logE(ROLES.expert.fa, `ضمانت‌نامه‌ی ${r.no} را صادر کرد`);
  notify({ kind: "done", title: "ضمانت‌نامه صادر شد", body: `شماره‌ی ${gno} به مبلغ ${short(r.data.amount)}، در وجه ${r.data.beneficiary}، تا ${jd(r.data.due)}. اصل آن را از صندوق تحویل بگیرید.`, link: ["req", r.id] });
}
function payAmount(r) { if (r.service === "debt") return chequeTotals(r, true).price; const d = r.decision; return d.first || d.amount; }
function doPayOrder(r, method) {
  const a = payAmount(r);
  r.pay = { no: `پ-${fa(1405)}-${fa(pad3(S.reqs.filter((x) => x.pay).length + 31))}`, amount: a, method, iban: S.org.iban, by: ROLES.finance.name, at: now() };
  advance(r, `دستور پرداخت ${r.pay.no} به مبلغ ${short(a)} صادر شد`); logE(ROLES.finance.fa, `دستور پرداخت ${r.no} را صادر کرد`);
}
function doPayOk(r) { r.pay.okBy = ROLES.finmgr.name; advance(r, "مدیر مالی دستور پرداخت را تأیید کرد"); logE(ROLES.finmgr.fa, `دستور پرداخت ${r.no} را تأیید کرد`); }
function doPayBack(r, note) { r.pay = null; advance(r, `دستور پرداخت برگشت: ${note}`, "payorder"); logE(ROLES.finmgr.fa, `دستور پرداخت ${r.no} را برگرداند`); }
function doPayExec(r, track) {
  r.pay.track = track; r.pay.paidAt = now(); r.paid = r.pay.amount;
  advance(r, `${short(r.pay.amount)} واریز شد · پیگیری ${track}`); logE(ROLES.finance.fa, `${short(r.pay.amount)} را برای ${r.no} واریز کرد`);
  notify({ kind: "done", title: r.service === "debt" ? "ثمن خرید دین واریز شد" : "مرحله‌ی اول تسهیلات واریز شد", body: `${money(r.pay.amount)} با ${r.pay.method} به ${S.org.bank} واریز شد. شماره‌ی پیگیری ${track}.`, link: ["req", r.id] });
}

/* ------------------------------------------------------------------ support: tickets with files both ways; VP letters */
const CATS = { credit_case: "پرونده‌ی اعتباری", financing: "تأمین مالی و خدمات", contracts: "قرارداد و امضا", payments_wallet: "پرداخت و کیف پول", technical_login: "فنی و ورود", other: "سایر" };
const TK_FA = { waiting_fund: ["در انتظار صندوق", "info"], waiting_you: ["منتظر پاسخ شما", "warning"], closed: ["بسته شد", "neutral"] };
function newTicket(t) {
  const k = { id: "t" + ++S.seq, no: `TK-${1040 + S.tickets.length + 1}`, status: "waiting_fund", msgs: [], ...t };
  k.msgs.push({ side: "co", who: "شما", text: t.text, files: t.files || [], at: now() }); delete k.text; delete k.files;
  S.tickets.unshift(k); logE("شرکت", `تیکت ${k.no} را ثبت کرد: ${k.subject}`); return k;
}
function ticketReply(k, side, text, files) {
  k.msgs.push({ side, who: side === "fund" ? `${ROLES[S.role].name} · ${ROLES[S.role].fa}` : "شما", text, files, at: now() });
  k.status = side === "fund" ? "waiting_you" : "waiting_fund";
  logE(side === "fund" ? ROLES[S.role].fa : "شرکت", `پاسخ روی تیکت ${k.no}${files.length ? ` با ${fa(files.length)} فایل` : ""}`);
  if (side === "fund") notify({ kind: "msg", title: `پاسخ صندوق به تیکت ${k.no}`, body: (text || "") + (files.length ? ` (${fa(files.length)} فایل پیوست)` : ""), link: ["ticket", k.id] });
}
const caseReq = () => S.reqs.find((r) => r.service === "case" && who(r));
function doCaseReview(r, p) { r.caseProp = p; advance(r, `حد ${short(p.limit)} تا ${jd(p.until)} پیشنهاد شد`); logE(ROLES.expert.fa, `برای ${r.no} حد ${short(p.limit)} پیشنهاد داد`); }
function doCaseDecide(r, limit) {
  S.limit = { total: limit, used: S.limit?.used ?? 0n, until: r.caseProp.until }; r.decision = { limit, until: r.caseProp.until };
  advance(r, `حد اعتباری ${short(limit)} تأیید و به شرکت ابلاغ شد`); logE(ROLES.fm.fa, `حد اعتباری ${r.no} را ${short(limit)} تعیین کرد`);
  notify({ kind: "done", title: "حد اعتباری شرکت تعیین شد", body: `${short(limit)} تا ${jd(r.caseProp.until)}. خدمات تأمین مالی و ضمانت‌نامه باز شد. تعیین حد به معنای اعطای تسهیلات نیست؛ هر درخواست جداگانه بررسی می‌شود.`, link: ["wallet"] });
  for (const x of S.reqs) if (stage(x) === "needlimit") advance(x, "حد اعتباری تعیین شد");
}
function registerLetter(f) {
  const r = newRequest("vp", { amount: f.amount, title: f.title, letter: f.no, pref: f.type, guarantor: f.guarantor, mode: f.mode }, ROLES.expert.fa);
  const L = { id: "l" + ++S.seq, reqId: r.id, at: now(), ...f }; S.letters.unshift(L);
  const wait = f.mode.startsWith("با حد") && !S.limit; if (wait) { r.pipe.unshift("needlimit"); r.si = 0; }
  notify({ kind: "info", title: "معرفی‌نامه‌ی معاونت برای شما ثبت شد", body: `نامه‌ی ${fa(f.no)} برای «${f.title}» به مبلغ ${short(f.amount)} (${f.type}، ${f.guarantor}). ${wait ? "این نامه با حد اعتباری صندوق است؛ برای ادامه، پرونده‌ی اعتباری را تشکیل دهید." : "فرایند را در «درخواست‌ها» دنبال کنید؛ لازم نیست نامه را خودتان بارگذاری کنید."}`, link: ["req", r.id], ...(wait ? { kind: "action", cta: "تشکیل پرونده‌ی اعتباری" } : {}) });
  return r;
}
function decisionLine(r) {
  const d = r.decision; if (!d) return "";
  if (r.service === "case") return `حد اعتباری ${short(d.limit)} تا ${jd(d.until)}`;
  if (r.service === "guarantee") return `${r.data.gmode === "multi" ? "سقف ضمانت‌نامه‌ها " + short(d.fw?.ceiling ?? 0n) : "مبلغ " + short(r.data.amount)} · ${gCostLine(r)}`;
  return `${TPL[d.tpl]?.aqd ?? ""} به مبلغ ${short(d.amount)}${d.fw ? ` · قرارداد دفعات تا سقف ${short(d.fw.ceiling)}` : ""}`;
}

/* ------------------------------------------------------------------ contract fields */
const SYS = new Set(["تاریخ قرارداد", "شماره قرارداد", "تاریخ امضا", "تعداد صفحات"]);
const ROWF = new Set(["صادرکننده چک", "شماره چک", "بانک", "تاریخ سررسید", "مبلغ چک (ریال)", "روز", "ماه", "سال"]);
const REQF = { "عنوان طرح": (r) => r.data.title, "نوع ضمانت‌نامه": (r) => r.data.gtype, "مبلغ ضمانت‌نامه (عدد)": (r) => r.data.amount, "تاریخ سررسید ضمانت‌نامه": (r) => jd(r.data.due), "تاریخ نامه درخواست": (r) => jd(r.created), "شماره نامه معاونت": (r) => fa(r.data.letter || ""), "تاریخ نامه معاونت": (r) => jd(r.created) };
const isMoney = (l) => /مبلغ|ارزش|ثمن|آورده|سقف|سود پیش|سهم صندوق از سود|کارمزد ضمانت/.test(l) && !/درصد|حروف|تعداد|نرخ/.test(l);
const DEAL = /مبلغ|مدت|تعداد|نرخ|درصد|دوره|فاصله|سقف|ارزش|ثمن|سهم|آورده|سود|مرحله|کارمزد|موضوع مشارکت/;
const DERIVED = (l) => /\(حروف\)/.test(l) || ["مدت کل (ماه)", "تاریخ شروع", "تاریخ پایان", "ارزش اسمی دیون (عدد)", "ثمن معامله (عدد)", "مبلغ قسط (عدد)", "تاریخ اولین قسط", "تاریخ اولین پرداخت", "مبلغ قرض‌الحسنه (عدد)", "کارمزد ضمانت‌نامه (عدد)"].includes(l);
function classify(l) {
  if (SYS.has(l)) return "system";
  if (/روزنامه رسمی/.test(l)) return "company";
  if (S.settings.fund[l] !== undefined || /صندوق$|داور|خط اعتباری/.test(l)) return "fund";
  if (ROWF.has(l)) return "rows";
  if (REQF[l]) return "req";
  if (DERIVED(l)) return "auto";
  if (/ضامن|وثیقه|پلاک|بخش ثبتی|شهرستان ملک|نشانی ملک|مفروز/.test(l)) return "party";
  if (/شرکت/.test(l)) return "company";
  if (/نرخ وجه التزام|خسارت تأخیر/.test(l)) return "committee";
  if (DEAL.test(l)) return "committee";
  return "manual";
}
const GROUPS = [["system", "سامانه", "auto"], ["fund", "صندوق و داور · از تنظیمات", "auto"], ["company", "شرکت · از احراز هویت", "auto"], ["req", "از درخواست", "auto"], ["committee", "مصوبه‌ی کمیته · قفل", "lock"], ["auto", "محاسبه‌شده", "auto"], ["rows", "جدول‌ها (چک‌ها، اقساط)", "auto"], ["party", "ضامنین و وثایق · کارشناس پر می‌کند", "man"], ["manual", "سایر · کارشناس پر می‌کند", "man"]];
const EDITABLE = new Set(["fund", "company", "party", "manual"]);
const labelsOf = (tpl) => { const seen = []; for (const m of TPL[tpl].text.matchAll(/«([^»]+)»/g)) if (!seen.includes(m[1]) && !/قانون|آیین|آئین|بانکداری|سفته‌ها|ماده/.test(m[1])) seen.push(m[1]); return seen; };
function committeeFields(tpl) { return labelsOf(tpl).filter((l) => classify(l) === "committee"); }
function defaultsFor(r, tpl) {
  const a = r.data.amount || 0n, m = {};
  for (const l of committeeFields(tpl)) {
    if (/مبلغ جعل/.test(l)) m[l] = (a * 124n) / 100n;
    else if (/مبلغ تأمین هزینه|مبلغ تسهیلات|کل آورده|آورده صندوق|مبلغ قرض/.test(l)) m[l] = a;
    else if (/مبلغ پرداخت مرحله اول/.test(l)) m[l] = a / 3n;
    else if (/مبلغ چک ضمانت|مبلغ سفته|مبلغ چک تضمین/.test(l)) m[l] = (a * 130n) / 100n;
    else if (/نرخ وجه التزام/.test(l)) m[l] = S.settings.rates.penaltyDaily;
    else if (/خسارت تأخیر/.test(l)) m[l] = S.settings.rates.qardLate;
    else if (/درصد سپرده قرض/.test(l)) m[l] = fa(S.settings.rates.deposit);
    else if (/درصد سپرده جایگزین/.test(l)) m[l] = fa(S.settings.rates.depositAlt);
    else if (/نرخ کارمزد/.test(l)) m[l] = tpl.startsWith("g") ? fa(S.settings.rates.gfee) : tpl.startsWith("i") ? "۰" : "۴";
    else if (/تعداد اقساط/.test(l)) m[l] = "۶";
    else if (/فاصله اقساط/.test(l)) m[l] = "۲";
    else if (/تعداد مراحل/.test(l)) m[l] = "۳";
    else if (/مدت عملیات|مدت پرداخت|دوره تنفس/.test(l)) m[l] = "۶";
    else if (/مدت بازپرداخت/.test(l)) m[l] = "۱۲";
    else if (/مدت مشارکت/.test(l)) m[l] = "۱۲";
    else if (/درصد سهم صندوق/.test(l)) m[l] = "۶۰";
    else if (/درصد آورده/.test(l)) m[l] = "۴۰";
    else if (/مدت/.test(l)) m[l] = "۱۲";
    else if (/^تعداد$/.test(l)) m[l] = "۶";
    else if (isMoney(l)) m[l] = a;
    else m[l] = "";
  }
  return m;
}
const fmtVal = (l, v) => (v === null || v === undefined || v === "" ? "" : typeof v === "bigint" ? (isMoney(l) ? rial(v) : fa(v)) : String(v));
function derived(c, l, r, dv) {
  const g = (k) => { const v = dv[k]; return typeof v === "bigint" ? v : BigInt(Math.round(num(v ?? 0))); };
  const n = (k) => num(dv[k] ?? 0);
  const start = c.signedAt?.d || S.today;
  if (/\(حروف\)/.test(l)) { const base = l.replace("(حروف)", "(عدد)"); const v = valueRaw(c, base); if (v === "" || v === undefined || v === null) return ""; const b = typeof v === "bigint" ? v : BigInt(Math.round(num(v))); return words(b) + (isMoney(base) ? "" : ""); }
  if (l === "مدت کل (ماه)") return fa((n("مدت عملیات (ماه)") || n("مدت پرداخت (ماه)")) + n("دوره تنفس (ماه)") + n("مدت بازپرداخت (ماه)"));
  if (l === "ارزش اسمی دیون (عدد)") return chequeTotals(r, true).face;
  if (l === "ثمن معامله (عدد)") return chequeTotals(r, true).price;
  if (l === "مبلغ قسط (عدد)") { const k = n("تعداد اقساط") || n("تعداد") || 1; const base = dv["مبلغ جعل (عدد)"] ?? dv["مبلغ تسهیلات (عدد)"] ?? r.decision?.amount ?? 0n; return BigInt(base) / BigInt(k); }
  if (l === "تاریخ شروع") return jd(start);
  if (l === "تاریخ پایان") { if (r.service === "guarantee") return jd(r.data.gmode === "multi" ? r.decision?.fw?.until : r.data.due); if (r.service === "debt") { const d = r.cheques.filter((x) => x.status === "ok").map((x) => x.due).sort().pop(); return jd(d || start); } const tot = (n("مدت عملیات (ماه)") || n("مدت پرداخت (ماه)") || n("مدت مشارکت") || 0) + n("دوره تنفس (ماه)") + n("مدت بازپرداخت (ماه)"); return jd(addMonths(start, tot || 24)); }
  if (l === "تاریخ اولین پرداخت") return jd(T.addDays(start, 10));
  if (l === "تاریخ اولین قسط") return jd(firstInstallment(c, r, dv));
  if (l === "مبلغ قرض‌الحسنه (عدد)") return gCost(r).dep;
  if (l === "کارمزد ضمانت‌نامه (عدد)") return gCost(r).fee;
  return "";
}
function firstInstallment(c, r, dv) { const n = (k) => num(dv[k] ?? 0); const start = c.signedAt?.d || S.today; return addMonths(T.addDays(start, 10), (n("مدت عملیات (ماه)") || n("مدت پرداخت (ماه)") || 6) + n("دوره تنفس (ماه)")); }
function rows(c, l, r, dv) {
  if (["روز", "ماه", "سال"].includes(l)) { const k = num(dv["تعداد اقساط"] ?? dv["تعداد"] ?? 6) || 6, every = num(dv["فاصله اقساط (ماه)"] ?? 2) || 2, f = firstInstallment(c, r, dv); return Array.from({ length: k }, (_, i) => { const [y, m, d] = T.isoToJalali(addMonths(f, i * every)).split("/"); return fa(l === "روز" ? d : l === "ماه" ? m : y); }); }
  const ok = r.cheques.filter((x) => x.status === "ok");
  const map = { "صادرکننده چک": (x) => x.issuer, "شماره چک": (x) => fa(x.sayad), "بانک": (x) => x.bank, "تاریخ سررسید": (x) => jd(x.due), "مبلغ چک (ریال)": (x) => rial(x.amount) };
  return ok.map(map[l]);
}
function valueRaw(c, l) {
  const r = R(c.reqId), src = classify(l);
  if (EDITABLE.has(src) && c.values[l] !== undefined) return c.values[l];
  if (src === "system") return l === "تاریخ قرارداد" ? jd(c.signedAt?.d || S.today) : l === "شماره قرارداد" ? c.no : l === "تاریخ امضا" ? (c.signedAt ? jd(c.signedAt.d) : "") : fa(Math.max(1, Math.ceil(TPL[c.tpl].text.length / 3600)));
  if (src === "fund") return S.settings.fund[l] ?? "";
  if (src === "company") return S.org.p[l] ?? "";
  if (src === "req") return REQF[l](r) ?? "";
  const dv = r.decision?.f?.[c.tpl] ?? {};
  if (src === "committee") return dv[l] ?? "";
  if (src === "auto") return derived(c, l, r, dv);
  if (src === "rows") return rows(c, l, r, dv);
  if (src === "party") return (r.data.guarantors || {})[l] ?? "";
  return "";
}
function fieldsOf(c) {
  return labelsOf(c.tpl).map((label) => {
    const src = classify(label), raw = valueRaw(c, label);
    const value = Array.isArray(raw) ? raw : fmtVal(label, raw);
    const optional = label === "تاریخ امضا";
    const missing = !optional && (Array.isArray(value) ? value.length === 0 : !String(value).trim());
    return { label, src, value, missing, optional };
  });
}
const missingOf = (c) => fieldsOf(c).filter((f) => f.missing && f.src !== "rows");

/* ------------------------------------------------------------------ contract document (preview, print, Word) */
function renderDoc(c, opts = {}) {
  const vals = opts.vals || Object.fromEntries(fieldsOf(c).map((f) => [f.label, f.value]));
  const counters = {};
  const fill = (s) => esc(s).replace(/«([^»]+)»/g, (all, l) => {
    if (!(l in vals)) return all;
    let v = vals[l];
    if (Array.isArray(v)) { const i = counters[l] = (counters[l] ?? -1) + 1; v = v[i] ?? ""; }
    return v === "" ? `<span class="f miss">«${l}»</span>` : `<span class="f ok">${esc(v)}</span>`;
  });
  const lines = TPL[c.tpl].text.split("\n"); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s{2,}\S/.test(l) && /\S\s{2,}\S/.test(l.trim())) {
      // a plain-text table: fixed-width columns, so header cells are placed by their character positions
      const block = []; while (i < lines.length && lines[i].trim() !== "" && (/^\s{2,}/.test(lines[i]) || /^-{3,}/.test(lines[i].trim()))) block.push(lines[i++]); i--;
      const cellsOf = (x) => [...x.matchAll(/\S(?:.*?\S)??(?=\s{2,}|\s*$)/g)].map((m) => ({ t: m[0], s: m.index, e: m.index + m[0].length }));
      const body = block.filter((x) => !/^[\s-]+$/.test(x)).map(cellsOf);
      if (!body.length) continue;
      const isRow = (cells) => cells.some((c) => [...c.t.matchAll(/«([^»]+)»/g)].some((m) => Array.isArray(vals[m[1]])));
      const widest = body.reduce((a, b) => (b.length > a.length ? b : a));
      const tmpl = body.find(isRow) || widest, n = tmpl.length, ti = body.indexOf(tmpl);
      const heads = ti > 0 ? body.slice(0, ti) : [body[0]];
      const rest = ti > 0 ? body.slice(ti) : body.slice(1);
      const headRow = (cells) => {
        if (cells.length >= n) return cells.map((c) => `<th>${fill(c.t)}</th>`).join("");
        const mid = (c) => (c.s + c.e) / 2; const owner = tmpl.map((tc) => { let best = -1, bd = 1e9; cells.forEach((c, k) => { const dd = mid(tc) >= c.s && mid(tc) <= c.e ? 0 : Math.min(Math.abs(mid(tc) - c.s), Math.abs(mid(tc) - c.e)); if (dd < bd) { bd = dd; best = k; } }); return bd > 0 && tc === tmpl[0] ? -1 : best; });
        const out2 = []; let j = 0; while (j < n) { const k = owner[j]; let span = 1; while (j + span < n && owner[j + span] === k) span++; const c = cells[k]; const used = k >= 0 && out2.some((x) => x.k === k); out2.push({ k, html: `<th${span > 1 ? ` colspan="${span}"` : ""}>${used || !c ? "" : fill(c.t)}</th>` }); j += span; }
        return out2.map((x) => x.html).join("");
      };
      const arrLen = isRow(tmpl) ? Math.max(...tmpl.flatMap((c) => [...c.t.matchAll(/«([^»]+)»/g)].map((m) => (Array.isArray(vals[m[1]]) ? vals[m[1]].length : 0)))) : 0;
      const dataRows = isRow(tmpl) ? [...Array.from({ length: Math.max(arrLen, 1) }, (_, k) => tmpl.map((c, j) => (j === 0 && /^\d+$/.test(c.t) ? { ...c, t: String(k + 1) } : c))), ...rest.filter((x) => !isRow(x))] : rest;
      out.push(`<table>${heads.map((h) => `<tr>${headRow(h)}</tr>`).join("")}${dataRows.map((rr) => `<tr>${rr.map((x) => `<td>${fill(x.t)}</td>`).join("")}${"<td></td>".repeat(Math.max(0, n - rr.length))}</tr>`).join("")}</table>`);
      continue;
    }
    if (!l.trim()) continue;
    const art = /^\s*(ماده|تبصره|پیوست)\s*[\d۰-۹]/.test(l) && l.length < 90;
    out.push(`<p${art ? ' class="art"' : ""}>${fill(l.trim())}</p>`);
  }
  const t = TPL[c.tpl];
  return `<div class="contract-doc${opts.print ? " print" : ""}"><h1>قرارداد ${esc(t.title)}</h1><div class="meta">شماره‌ی ${esc(c.no)} · تاریخ ${esc(vals["تاریخ قرارداد"] || jd(S.today))}${opts.ver ? ` · نسخه‌ی ${fa(opts.ver)}` : ""}</div>${out.join("")}<div class="sig"><div>${esc(S.settings.fund["نام صندوق"])}</div><div>${esc(S.org.p["نام شرکت"])}</div></div><div class="foot">این سند در سامانه‌ی صندوق ساخته شده است.</div></div>`;
}
function docHtml(c, ver) {
  const v = ver ? c.versions.find((x) => x.v === ver) : null;
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(TPL[c.tpl].title)} - ${esc(c.no)}</title><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;700&display=swap" rel="stylesheet"><style>body{margin:0;padding:0}${window.APP_CSS.doc}</style></head><body>${renderDoc(c, { print: true, vals: v?.vals, ver })}</body></html>`;
}
/* "چاپ" opens a print view: the real app prints directly; inside the hosted demo the browser's print dialog may be blocked,
   so the view also offers the Word file (the downloads capability when hosted, a plain download when opened as a file). */
function printDoc(c, ver) {
  const box = document.getElementById("docview"), f = document.getElementById("printer");
  box.hidden = false; box.dataset.id = c.id; box.dataset.ver = ver || "";
  document.getElementById("docview-t").textContent = `${TPL[c.tpl].title} · ${c.no}${ver ? ` · نسخه‌ی ${fa(ver)}` : ""}`;
  const d = f.contentDocument; d.open(); d.write(docHtml(c, ver).replace("<body>", '<body style="background:#e2e8f0;padding:24px"><div style="background:#fff;max-width:794px;margin:0 auto;padding:48px 56px;box-shadow:0 2px 10px rgba(0,0,0,.15)">').replace("</body>", "</div></body>")); d.close();
}
async function downloadWord(c, ver) {
  const filename = `${TPL[c.tpl].title} - ${en(c.no)}${ver ? " - v" + ver : ""}.doc`, data = "\ufeff" + docHtml(c, ver);
  try {
    const dl = window.claude?.use ? await window.claude.use("downloads") : null;
    if (dl) { await dl.save({ filename, data: new Blob([data], { type: "application/msword" }) }); return toast("فایل Word آماده شد."); }
  } catch (e) { return toast("دریافت فایل انجام نشد."); }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type: "application/msword" })); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
}
/* ------------------------------------------------------------------ icons (apps/web/components/Icons.tsx) */
const P = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
const IC = {
  home: `<svg viewBox="0 0 24 24"><path ${P} d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg>`,
  case: `<svg viewBox="0 0 24 24"><path ${P} d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path ${P} d="M14 3v5h5M9 13h6M9 17h4"/></svg>`,
  wallet: `<svg viewBox="0 0 24 24"><path ${P} d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1z"/><path ${P} d="M4 7V6a2 2 0 0 1 2-2h10v3M16 13.5h2"/></svg>`,
  more: `<svg viewBox="0 0 24 24"><path ${P} d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/></svg>`,
  facility: `<svg viewBox="0 0 24 24"><ellipse ${P} cx="12" cy="6" rx="7" ry="3"/><path ${P} d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></svg>`,
  guarantee: `<svg viewBox="0 0 24 24"><path ${P} d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6z"/><path ${P} d="M9 12l2 2 4-4"/></svg>`,
  invest: `<svg viewBox="0 0 24 24"><path ${P} d="M4 17l5-5 4 4 7-7M15 9h5v5"/></svg>`,
  consult: `<svg viewBox="0 0 24 24"><circle ${P} cx="12" cy="12" r="9"/><path ${P} d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>`,
  chev: `<svg viewBox="0 0 24 24" class="chev"><path ${P} d="M15 6l-6 6 6 6"/></svg>`,
  bell: `<svg viewBox="0 0 24 24"><path ${P} d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path ${P} d="M10 20a2 2 0 0 0 4 0"/></svg>`,
  msg: `<svg viewBox="0 0 24 24"><path ${P} d="M4 5h16v11H9l-5 4z"/></svg>`,
  ok: `<svg viewBox="0 0 24 24"><path ${P} d="M5 12l4 4 10-10"/></svg>`,
  todo: `<svg viewBox="0 0 24 24"><circle ${P} cx="12" cy="12" r="9"/><path ${P} d="M12 7v5l3 2"/></svg>`,
  info: `<svg viewBox="0 0 24 24"><circle ${P} cx="12" cy="12" r="9"/><path ${P} d="M12 11v5M12 8h.01"/></svg>`,
};
const chip = (t, tone = "neutral") => `<span class="chip chip-${tone}">${t}</span>`;
const coChip = (r) => { const w = who(r); if (!w) return chip("انجام شد", "success"); if (w === "company") return chip(stage(r) === "cheques" && r.cheques.some((c) => c.status === "fix") ? "نیاز به اصلاح" : "اقدام شما", stage(r) === "cheques" && r.cheques.some((c) => c.status === "fix") ? "danger" : "warning"); if (stage(r) === "physical") return chip("امضای حضوری", "info"); if (stage(r).startsWith("pay")) return chip("پرداخت در جریان", "info"); return chip("در بررسی", "info"); };
const CON_FA = { draft: ["در حال آماده‌سازی", "neutral"], review: ["منتظر تأیید مدیر اعتبارات", "info"], published: ["منتظر امضای شما", "warning"], signed: ["امضای دیجیتال شد · منتظر امضای حضوری", "info"], final: ["نهایی", "success"] };
const CON_ST = { draft: ["پیش‌نویس", "neutral"], review: ["منتظر تأیید", "info"], published: ["منتشر شد · منتظر امضای شرکت", "warning"], signed: ["امضای دیجیتال شد", "info"], final: ["نهایی", "success"] };

/* ------------------------------------------------------------------ company app */
function coNexts() {
  const out = [];
  for (const r of S.reqs) {
    const s = stage(r), nm = SVC[r.service].fa;
    if (s === "cheques") { const fix = r.cheques.filter((c) => c.status === "fix").length; out.push(fix ? { tone: "danger", k: "قدم بعدی", t: `${fa(fix)} چک نیاز به اصلاح دارد`, s: nm, l: "اصلاح چک‌ها", go: ["req", r.id] } : { tone: "success", k: "شرایط خرید دین آماده است", t: "تصویر چک‌ها را بارگذاری کنید", s: `سقف ${short(r.decision.ceiling)} · نرخ ${fa(r.decision.rate)}٪ ماهانه`, l: "بارگذاری چک‌ها", go: ["req", r.id] }); }
    if (s === "sign") { const c = r.cons.map(C).find((x) => x.status === "published"); if (c) out.push({ tone: "success", k: "قرارداد آماده است", t: `قرارداد ${TPL[c.tpl].title} را امضا کنید`.replace("قرارداد قرارداد", "قرارداد"), s: `${nm} · ${c.no}`, l: "خواندن و امضا", go: ["con", c.id] }); }
    if (s === "deposit") out.push({ tone: "warning", k: "قدم بعدی", t: "سپرده و کارمزد ضمانت‌نامه را بپردازید", s: gCostLine(r), l: "پرداخت", go: ["req", r.id] });
    if (s === "needlimit" && !caseReq()) out.push({ tone: "warning", k: "قدم بعدی", t: "برای ادامه‌ی معرفی‌نامه، پرونده‌ی اعتباری را تشکیل دهید", s: `${esc(r.data.title)} · ${short(r.data.amount)}`, l: "تشکیل پرونده‌ی اعتباری", go: ["case"] });
    if (r.service === "vp" && !r.seen && who(r) !== "company") out.push({ tone: "info", k: "معرفی‌نامه‌ی معاونت", t: "معرفی‌نامه‌ی معاونت برای شما ثبت شد", s: `${esc(r.data.title)} · ${short(r.data.amount)} · ${STG[s].fa}`, l: "پیگیری", go: ["req", r.id] });
    if (s === "pick") out.push({ tone: "warning", k: "قدم بعدی", t: "زمان امضای حضوری را انتخاب کنید", s: `${nm} · ${fa(r.slots.length)} زمان پیشنهادی`, l: "انتخاب زمان", go: ["req", r.id] });
    if (s === "physical") out.push({ tone: "info", k: "امضای حضوری", t: slotText(r.invite), s: `${nm} · اصل مدارک و تضامین را همراه بیاورید`, l: "جزئیات", go: ["req", r.id] });
  }
  const rank = { danger: 0, warning: 1, success: 2, info: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
function coShell(main, active) {
  const unread = S.notes.filter((n) => !n.read).length;
  const nav = [["home", "خانه", IC.home], ["reqs", "درخواست‌ها", IC.case], ["wallet", "دارایی", IC.wallet], ["more", "حساب", IC.more]];
  const sec = { case: "home", home: "home", reqs: "reqs", req: "reqs", con: "reqs", services: "reqs", svc: "reqs", wallet: "wallet", more: "more", notes: "", tickets: "more", ticket: "more", chat: "more" };
  return `<div class="shell"><nav class="nav" aria-label="منوی اصلی">${nav.map(([r, l, i]) => `<a data-a="go" data-r="${r}" ${sec[active] === r ? 'aria-current="page"' : ""}>${i}<span>${l}</span></a>`).join("")}</nav>
  <div class="shell-body"><header class="top"><span class="brand">صندوق پژوهش و فناوری</span><select class="org-switch" aria-label="سازمان فعال"><option>${esc(S.org.legal)}</option></select>
  <button class="bell" data-a="go" data-r="notes" aria-label="اعلان‌ها${unread ? `، ${fa(unread)} خوانده‌نشده` : ""}">${IC.bell}<span>اعلان‌ها</span>${unread ? `<span class="badge">${fa(unread)}</span>` : ""}</button></header>
  <main class="main">${main}</main></div></div>${coSheet()}`;
}
const back = (r, l, id) => `<button class="v2-link" data-a="go" data-r="${r}"${id ? ` data-id="${id}"` : ""} style="margin-bottom:8px">→ ${l}</button>`;
function coHome() {
  const nx = coNexts(), first = nx[0];
  const fresh = S.reqs.every((r) => r.service === "case");
  const cr = caseReq();
  const hero = first || (!S.limit && !cr ? { tone: "info", k: "شروع", t: "اول حد اعتباری شرکت را تعیین کنید", s: "حد اعتباری یک بار تعیین می‌شود و خدمات تأمین مالی و ضمانت‌نامه با آن باز می‌شوند.", l: "تشکیل پرونده‌ی اعتباری", go: ["case"] } : cr ? { tone: "info", k: "پرونده‌ی اعتباری", t: "پرونده‌ی اعتباری شما در بررسی است", s: STG[stage(cr)].co, l: "پیگیری", go: ["req", cr.id] } : fresh ? { tone: "info", k: "شروع", t: "کدام خدمت مناسب شماست؟", s: `حد اعتباری شما ${short(limitLeft())} است. خدمات صندوق را ببینید.`, l: "مشاهده‌ی خدمات", go: ["services"] } : { tone: "calm", k: "", t: "کار فوری‌ای ندارید", s: "هر خبر تازه را در اعلان‌ها می‌بینید.", l: "" });
  const facN = 3 + (S.org.kb ? 1 : 0);
  const gfw = fwOf("guarantee"), gReq = S.reqs.find((r) => r.service === "guarantee" && who(r));
  const live = S.reqs.filter((r) => who(r)).slice(0, 3);
  const lim = S.limit ? `<span>حد اعتباری</span>${chip(`مانده ${short(limitLeft())}`, "success")}` : `<span>حد اعتباری</span>${chip("هنوز تعیین نشده")}`;
  return `<header class="v2-head"><div><div class="v2-hello">سلام، ${esc(S.org.user)}</div><div class="v2-co">${esc(S.org.legal)}</div></div><button class="v2-limit" data-a="go" data-r="${S.limit ? "wallet" : "case"}">${lim}</button></header>
  <section class="v2-hero tone-${hero.tone}">${hero.k ? `<div class="v2-hero-k">${hero.k}</div>` : ""}<div class="v2-hero-t">${esc(hero.t)}</div>${hero.s ? `<div class="v2-hero-s">${esc(hero.s)}</div>` : ""}
  ${hero.l || nx.length > 1 ? `<div class="v2-hero-a">${hero.l ? `<button class="btn btn-primary" data-a="go" data-r="${hero.go[0]}" ${hero.go[1] ? `data-id="${hero.go[1]}"` : ""}>${hero.l}</button>` : ""}${nx.length > 1 ? `<button class="v2-link" data-a="go" data-r="reqs">${fa(nx.length - 1)} کار دیگر</button>` : ""}</div>` : ""}</section>
  <h2 class="v2-h">چه نیازی دارید؟</h2>
  <div class="v2-tiles">
   ${tile("services", IC.facility, "facility", "تسهیلات و خرید دین", "منابع مالی برای ساخت و تولید، یا نقد کردن چک‌های مشتریان", S.limit ? [`حد: مانده ${short(limitLeft())}`, "success"] : null)}
   ${tile("svc", IC.guarantee, "guarantee", "ضمانت‌نامه", "برای کارفرما یا مناقصه؛ تکی یا به دفعات", gReq ? ["در جریان", "info"] : gfw ? [`مانده ${short(gfw.ceiling - gfw.used)}`, "success"] : null, "guarantee")}
   ${tile("none", IC.invest, "invest", "جذب سرمایه", "معرفی طرح برای سرمایه‌گذاری صندوق یا تأمین مالی جمعی", null)}
   ${tile("none", IC.consult, "enable", "مشاوره", "راهنمایی تخصصی، با رزرو وقت", ["رزرو وقت", "neutral"])}
  </div>
  <button class="card opp-banner" data-a="go" data-r="none" style="width:100%;font:inherit;text-align:start;cursor:pointer"><span class="grow"><span class="v2-item-t">فرصت‌های سرمایه‌گذاری</span><span class="v2-item-s">طرح‌های برگزیده‌ی صندوق برای تأمین مالی جمعی</span></span>${IC.chev}</button>
  ${live.length ? `<div class="v2-row-head"><h2 class="v2-h">در جریان</h2><button class="v2-link" data-a="go" data-r="reqs">همه</button></div><div class="v2-list">${live.map(reqItem).join("")}</div>` : ""}
  <div class="v2-list v2-help">${[["services", "خدمات صندوق و شرایط هر یک"], ["tickets", "پشتیبانی (تیکت)"], ["svc|vp", "معرفی‌نامه‌ی معاونت علمی"]].map(([g, t]) => `<button class="v2-item" data-a="go" data-r="${g.split("|")[0]}" ${g.includes("|") ? `data-id="${g.split("|")[1]}"` : ""}><span class="grow"><span class="v2-item-t">${t}</span></span>${IC.chev}</button>`).join("")}</div>`;
}
const tile = (r, ic, k, t, d, s, id) => `<button class="v2-tile" data-a="go" data-r="${r}" ${id ? `data-id="${id}"` : ""}><span class="v2-tile-ic v2-ic-${k}">${ic}</span><span class="v2-tile-t">${t}</span><span class="v2-tile-d">${d}</span>${s ? `<span class="v2-tile-s tone-${s[1]}">${s[0]}</span>` : ""}</button>`;
const reqItem = (r) => `<button class="v2-item" data-a="go" data-r="req" data-id="${r.id}"><span class="grow"><span class="v2-item-t">${SVC[r.service].fa}</span><span class="v2-item-s">${r.no}${r.data.amount ? " · " + short(r.data.amount) : ""}</span></span>${coChip(r)}${IC.chev}</button>`;
function coServices() {
  const it = (key, t, s, c) => `<button class="v2-item" data-a="go" data-r="svc" data-id="${key}"><span class="grow"><span class="v2-item-t">${t}</span><span class="v2-item-s">${s}</span></span>${c}${IC.chev}</button>`;
  return `${back("home", "خانه")}<h1 class="v2-title">خدمات صندوق</h1><p class="v2-lead">مسیر مناسب را انتخاب کنید. شرایط دقیق هر خدمت را کارشناس اعتبارات و کمیته برای شرکت شما تعیین می‌کنند.</p>${limitGate("services")}
  <h2 class="v2-h">تسهیلات و تأمین مالی</h2><div class="v2-list">
   ${it("credit", "خط اعتباری صندوق نوآوری و شکوفایی", "جعاله؛ برای نمونه‌سازی قرض‌الحسنه", S.org.kb ? chip("دانش‌بنیان", "success") : chip("فقط دانش‌بنیان"))}
   ${it("internal", "تسهیلات داخلی صندوق", "جعاله، مشارکت مدنی، فروش اقساطی یا قرض‌الحسنه", "")}
   ${it("debt", "خرید دین", "نقد کردن چک‌های مشتریان پیش از سررسید", "")}
   ${it("vp", "با معرفی‌نامه‌ی معاونت", S.letters.length ? `${fa(S.letters.length)} نامه برای شرکت شما ثبت شده` : "نامه را کارشناس صندوق ثبت می‌کند", chip("با معرفی‌نامه", "info"))}
  </div><h2 class="v2-h">ضمانت‌نامه</h2><div class="v2-list">${it("guarantee", "ضمانت‌نامه", "تکی، یا به دفعات از یک سقف با تضامین یک‌باره", "")}</div>
  <h2 class="v2-h">جذب سرمایه</h2><div class="v2-list"><button class="v2-item" data-a="go" data-r="none"><span class="grow"><span class="v2-item-t">تأمین مالی جمعی</span><span class="v2-item-s">قرارداد جعاله با بازپرداخت منعطف</span></span>${IC.chev}</button></div>`;
}
function limitGate(where) {
  if (S.limit) return "";
  const cr = caseReq();
  return cr ? `<div class="banner banner-info" style="margin-bottom:16px">پرونده‌ی اعتباری شما در بررسی است (${STG[stage(cr)].fa}). پس از تعیین حد، ${where === "services" ? "خدمات تأمین مالی و ضمانت‌نامه" : "این خدمت"} باز می‌شود. <button class="linklike" data-a="go" data-r="req" data-id="${cr.id}">پیگیری</button></div>`
    : `<div class="card stack-sm" style="margin-bottom:16px;border:2px solid #fcd34d;background:#fffbeb"><strong>اول حد اعتباری شرکت تعیین می‌شود</strong><span class="t-small">${where === "services" ? "خدمات تأمین مالی و ضمانت‌نامه" : "این خدمت"} پس از تعیین حد اعتباری باز می‌شود. حد یک بار برای شرکت تعیین می‌شود و برای همه‌ی خدمات به کار می‌رود.</span><button class="btn btn-primary btn-sm" data-a="go" data-r="case" style="align-self:flex-start">تشکیل پرونده‌ی اعتباری</button></div>`;
}
function coCase() {
  const cr = S.reqs.find((r) => r.service === "case");
  if (cr) return coReq(cr.id);
  const doc = (id, l) => `<div class="row" style="justify-content:space-between;border:1px solid var(--neutral-300);border-radius:12px;padding:10px 12px"><span>${l}</span>${attachInput(id)}</div>`;
  return `${back("home", "خانه")}<h1 class="v2-title">پرونده‌ی اعتباری</h1><p class="v2-lead">${SVC.case.lead}</p>
  <ol class="v2-steps" style="margin-bottom:20px">${PIPE.case.filter((x) => x !== "done").map((x, i) => `<li><span class="step-no">${fa(i + 2)}</span><span>${STG[x].fa} <span class="t-small t-muted">· ${ROLES[STG[x].who].fa}</span></span></li>`).join("").replace("<li>", `<li><span class="step-no">${fa(1)}</span><span>ارسال پرونده <span class="t-small t-muted">· شما</span></span></li><li>`)}</ol>
  <div class="card stack"><h2 class="t-h3">پرونده</h2><div class="field"><label for="camt">تأمین مالی موردنیاز در یک سال آینده (تومان)</label><input class="input" id="camt" value="۱۰٬۰۰۰٬۰۰۰٬۰۰۰"></div>
   ${doc("cf1", "صورت‌های مالی دو سال اخیر")}${doc("cf2", "گردش حساب ۱۲ ماه")}${doc("cf3", "اظهارنامه‌ی مالیاتی")}
   <button class="btn btn-primary btn-block" data-a="case-submit">ارسال پرونده</button><p class="t-small t-muted">تعیین حد اعتباری به معنای اعطای تسهیلات یا ارائه‌ی خدمات صندوق نیست. پس از تعیین حد، هر درخواست جداگانه بررسی می‌شود.</p></div>`;
}
function coSvc(key) {
  const s = SVC[key]; const steps = (key === "debt" ? PIPE.debt : key === "guarantee" ? (S.co.gmode === "multi" && fwOf("guarantee") ? PIPE.gnext : S.co.gmode === "multi" ? PIPE.gfirst : PIPE.gsingle) : PIPE.facility).filter((x) => x !== "done");
  if (key === "credit" && !S.org.kb) return `${back("services", "خدمات")}<h1 class="v2-title">${s.fa}</h1><p class="v2-lead">${s.lead}</p><div class="banner banner-warning">این خدمت فقط برای شرکت‌های دانش‌بنیان است. شرکت شما در فهرست دانش‌بنیان ثبت نشده است.</div>
   <div class="v2-step" style="margin-top:16px"><span class="v2-step-t">تسهیلات داخلی صندوق همان عقدها را دارد.</span><button class="btn btn-secondary btn-sm" data-a="go" data-r="svc" data-id="internal">تسهیلات داخلی</button></div>`;
  if (["credit", "internal", "debt", "guarantee"].includes(key) && !S.limit) return `${back("services", "خدمات")}<h1 class="v2-title">${s.fa}</h1><p class="v2-lead">${s.lead}</p>${limitGate("svc")}`;
  if (key === "vp") return `${back("services", "خدمات")}<h1 class="v2-title">معرفی‌نامه‌ی معاونت علمی</h1><p class="v2-lead">${s.lead}</p>
   ${S.letters.length ? S.letters.map((L) => { const r = R(L.reqId); return `<div class="card stack-sm" style="margin-bottom:12px;border:2px solid #bfd3fb"><div class="row-between"><strong>نامه‌ی ${fa(L.no)}</strong>${coChip(r)}</div><dl class="kv"><dt>طرح</dt><dd>${esc(L.title)}</dd><dt>مبلغ</dt><dd>${short(L.amount)}</dd><dt>نوع</dt><dd>${L.type} · ${L.guarantor}</dd><dt>تاریخ نامه</dt><dd>${jd(L.date)}</dd><dt>نوع تأمین</dt><dd>${L.mode}</dd></dl><button class="btn btn-secondary btn-sm" data-a="go" data-r="req" data-id="${r.id}">پیگیری درخواست ${r.no}</button></div>`; }).join("") : `<div class="banner banner-info" style="margin-bottom:16px">برای شرکت شما معرفی‌نامه‌ای ثبت نشده است. اگر نامه صادر شده ولی اینجا نمی‌بینید، <button class="linklike" data-a="go" data-r="tickets">تیکت پشتیبانی</button> ثبت کنید.</div>`}
   <div class="card stack-sm"><h2 class="t-h3">چگونه کار می‌کند</h2><p class="t-small">معاونت علمی نامه را مستقیم به صندوق می‌فرستد. کارشناس صندوق مشخصات نامه را برای شرکت شما ثبت می‌کند و فرایند در «درخواست‌ها» نمایش داده می‌شود؛ لازم نیست نامه را خودتان بارگذاری کنید.</p><p class="t-small t-muted">نوع تسهیلات (جعاله یا قرض‌الحسنه) و با یا بدون ضامن بودن طبق نامه است.</p></div>`;
  const f = (id, l, ph = "", hint = "", v = "") => `<div class="field"><label for="${id}">${l}</label><input class="input" id="${id}" placeholder="${ph}" value="${v}">${hint ? `<span class="field-hint">${hint}</span>` : ""}</div>`;
  const sel = (id, l, opts) => `<div class="field"><label for="${id}">${l}</label><select class="input" id="${id}">${opts.map((o) => `<option>${o}</option>`).join("")}</select></div>`;
  let form = "";
  if (key === "debt") form = f("amt", "جمع تقریبی مبلغ چک‌ها (تومان)", "مثلاً ۱٬۶۰۰٬۰۰۰٬۰۰۰", "", "۱٬۶۰۰٬۰۰۰٬۰۰۰") + f("cnt", "تعداد چک‌ها", "", "", "۴") + f("title", "مشتریان صادرکننده‌ی چک", "", "اختیاری", "مشتریان پروژه‌ی سنسور");
  if (key === "internal") form = f("title", "عنوان طرح", "", "", "خط تولید سنسور") + f("amt", "مبلغ موردنیاز (تومان)", "", "", "۳٬۰۰۰٬۰۰۰٬۰۰۰") + f("months", "مدت پیشنهادی (ماه)", "", "", "۲۴") + sel("pref", "نوع قرارداد", ["پیشنهاد صندوق", "جعاله", "مشارکت مدنی", "فروش اقساطی", "قرض‌الحسنه"]);
  if (key === "credit") form = f("title", "عنوان طرح", "", "", "نمونه‌ی اولیه‌ی حسگر صنعتی") + f("amt", "مبلغ موردنیاز (تومان)", "", "", "۲٬۰۰۰٬۰۰۰٬۰۰۰") + sel("purpose", "هدف", ["نمونه‌سازی", "تولید و تجاری‌سازی", "توسعه‌ی محصول"]);
  if (key === "guarantee") {
    const gfw = fwOf("guarantee"); const m = S.co.gmode;
    form = `<div class="seg2"><button data-a="set" data-k="gmode" data-v="single" aria-pressed="${m === "single"}">تکی</button><button data-a="set" data-k="gmode" data-v="multi" aria-pressed="${m === "multi"}">به دفعات از سقف</button></div>
     ${m === "multi" ? (gfw ? `<div class="banner banner-success">سقف ضمانت‌نامه‌ها: مانده ${short(gfw.ceiling - gfw.used)} از ${short(gfw.ceiling)} تا ${jd(gfw.until)}. تضامین قبلاً سپرده شده؛ فقط همین فرم را بفرستید.</div>` : `<div class="banner banner-info">بار اول، قرارداد ضمانت‌نامه به دفعات با یک سقف بسته می‌شود و تضامین یک بار گرفته می‌شود. صدورهای بعدی فقط با همین فرم انجام می‌شود.</div>`) : ""}
     ${sel("gtype", "نوع ضمانت‌نامه", GTYPES)}${f("amt", "مبلغ ضمانت‌نامه (تومان)", "", "", "۵۰۰٬۰۰۰٬۰۰۰")}${f("ben", "ذی‌نفع (کارفرما)", "", "", "شرکت آب و فاضلاب نمونه")}${f("due", "سررسید", "۱۴۰۶/۰۳/۳۱", "", "۱۴۰۶/۰۳/۳۱")}
     <div class="field"><label for="letterf">نامه‌ی درخواست کارفرما</label><input type="file" id="letterf" class="input"></div>`;
  }
  return `${back("services", "خدمات")}<h1 class="v2-title">${s.fa}</h1><p class="v2-lead">${s.lead}</p>
  <h2 class="v2-h">مسیر</h2><ol class="v2-steps" style="margin-bottom:20px">${steps.map((x, i) => `<li><span class="step-no">${fa(i + 1)}</span><span>${STG[x].fa}${STG[x].who && STG[x].who !== "company" ? ` <span class="t-small t-muted">· ${ROLES[STG[x].who].fa}</span>` : STG[x].who === "company" ? ' <span class="t-small t-muted">· شما</span>' : ""}</span></li>`).join("")}</ol>
  ${key === "debt" ? `<div class="banner banner-info" style="margin-bottom:16px">ارزش اسمی چک‌ها از حد اعتباری شما کم می‌شود. ثمن = مبلغ چک منهای (نرخ ماهانه × روزهای مانده تا سررسید ÷ ۳۰).</div>` : ""}
  <div class="card stack"><h2 class="t-h3">درخواست</h2>${form}<button class="btn btn-primary btn-block" data-a="svc-submit" data-id="${key}">ثبت درخواست</button></div>`;
}
function coReqs() {
  const t = S.co.rtab;
  const list = t === "req" ? (S.reqs.length ? `<div class="v2-list">${S.reqs.map(reqItem).join("")}</div>` : `<div class="card empty"><span class="empty-ill">${IC.case}</span><strong>هنوز درخواستی ندارید</strong><span>از بخش خدمات شروع کنید.</span><button class="btn btn-primary" data-a="go" data-r="services">مشاهده‌ی خدمات</button></div>`)
    : (S.cons.filter((c) => c.status !== "draft" && c.status !== "review").length ? `<div class="v2-list">${S.cons.filter((c) => c.status !== "draft" && c.status !== "review").map((c) => `<button class="v2-item" data-a="go" data-r="con" data-id="${c.id}"><span class="grow"><span class="v2-item-t">${TPL[c.tpl].title}</span><span class="v2-item-s">${c.no}${c.framework ? " · قرارداد دفعات" : ""}</span></span>${chip(...CON_FA[c.status])}${IC.chev}</button>`).join("")}</div>` : `<div class="card empty"><strong>قراردادی برای نمایش نیست</strong><span>قرارداد پس از آماده شدن برای امضا اینجا می‌آید.</span></div>`);
  return `<div class="page-title"><h1 class="t-h1">درخواست‌ها</h1><button class="btn btn-secondary btn-sm" data-a="go" data-r="services">درخواست تازه</button></div>
  <div class="seg2"><button data-a="set" data-k="rtab" data-v="req" aria-pressed="${t === "req"}">درخواست‌ها</button><button data-a="set" data-k="rtab" data-v="con" aria-pressed="${t === "con"}">قراردادها</button></div>${list}`;
}
function dots(r) { const p = r.pipe.filter((x) => x !== "done"); return `<div class="v2-dots">${p.map((x, i) => `<span class="${i < r.si ? "done" : i === r.si ? "now" : ""}"></span>`).join("")}</div>`; }
function termsGrid(r) {
  const d = r.decision; if (!d || r.service === "case") return "";
  let cells = [];
  if (r.service === "debt") cells = [["سقف خرید دین", short(d.ceiling)], ["نرخ ماهانه", d.rate ? fa(d.rate) + "٪" : "در انتظار"], ["حداکثر تا سررسید", fa(d.months) + " ماه"], ["اعتبار شرایط تا", jd(d.until)]];
  else if (r.service === "guarantee") { const g = gCost(r); cells = [["مبلغ", short(r.data.amount)], ["سپرده", `${fa(g.depPct)}٪ · ${short(g.dep)}`], ["کارمزد", g.fee ? short(g.fee) : "ندارد"], ["سررسید", jd(r.data.due)]]; }
  else { const f = d.f[d.tpl] || {}; cells = [["نوع قرارداد", TPL[d.tpl].aqd], ["مبلغ", short(d.amount)], ["اقساط", f["تعداد اقساط"] ? `${fa(f["تعداد اقساط"])} قسط` : "—"], ["تنفس", f["دوره تنفس (ماه)"] ? `${fa(f["دوره تنفس (ماه)"])} ماه` : "—"]]; }
  return `<h2 class="v2-h">شرایط مصوب</h2><div class="terms" style="margin-bottom:20px">${cells.map(([a, b]) => `<div><small>${a}</small><b>${b}</b></div>`).join("")}</div>${d.coll?.length ? `<p class="v2-note" style="margin:-8px 2px 20px">تضامین: ${d.coll.map((k) => `${k.type}${k.amount ? " " + (typeof k.amount === "bigint" ? short(k.amount) : fa(k.amount)) : ""}`).join("، ")}</p>` : ""}`;
}
function chequeForm(r) {
  const d = r.decision, t = chequeTotals(r), room = d.ceiling < limitLeft() || !S.limit ? d.ceiling : limitLeft();
  const editable = (c) => c.status === "new" || c.status === "fix";
  const row = (c, i) => {
    const p = price(r, c), ed = editable(c);
    const st = { new: chip("تازه"), fix: chip("نیاز به اصلاح", "danger"), ok: chip("تأیید شد", "success"), sent: chip("فرستاده شد", "info"), out: chip("بیرون از قرارداد") }[c.status];
    const inp = (k, l, v, ltr) => `<div class="field"><label class="t-small">${l}</label><input class="input${ltr ? " input-ltr" : ""}" data-chq="${c.id}|${k}" value="${esc(v)}" ${ed ? "" : "readonly"}></div>`;
    return `<div class="chq ${c.status === "fix" ? "bad" : c.status === "ok" ? "ok" : ""}"><div class="chq-h"><strong>چک ${fa(i + 1)}</strong><span class="row" style="gap:6px">${st}${c.status === "new" ? `<button class="btn btn-ghost btn-sm" data-a="chq-del" data-id="${c.id}">حذف</button>` : ""}</span></div>
     ${c.status === "fix" ? `<div class="banner banner-danger">${esc(c.reason)}</div>` : ""}
     <div class="chq-g">${inp("issuer", "صادرکننده", c.issuer)}${inp("bank", "بانک", c.bank)}${inp("sayad", "شماره‌ی صیادی", fa(c.sayad))}${inp("due", "سررسید", c.due ? jd(c.due) : "")}</div>${inp("amount", "مبلغ (تومان)", tIn(c.amount))}
     <div class="chq-img">${c.img ? `<img src="${c.img}" alt="تصویر چک">` : `<span class="ph"></span>`}<span class="grow">${c.img ? esc(c.imgName) : "تصویر رو و پشت چک"}</span>${ed ? `<label class="btn btn-outline btn-sm">انتخاب تصویر<input type="file" accept="image/*" data-chqf="${c.id}" hidden></label>` : ""}</div>
     ${c.due && c.amount ? `<div class="t-small t-muted">${fa(p.days)} روز تا سررسید · تنزیل ${short(p.disc)} · ثمن ${short(p.price)}</div>` : ""}</div>`;
  };
  return `<div class="stack">${r.cheques.map(row).join("")}<button class="btn btn-outline" data-a="chq-add">+ افزودن چک</button>
  <div class="card"><div class="sum-row"><span>ارزش اسمی</span><b>${money(t.face)}</b></div><div class="sum-row"><span>تنزیل</span><b>${money(t.disc)}</b></div><div class="sum-row"><span>ثمن (پرداختی به شما)</span><b>${money(t.price)}</b></div><div class="sum-row t-muted"><span>جای خالی سقف</span><b>${money(room - t.face)}</b></div></div>
  <button class="btn btn-primary btn-block" data-a="chq-submit" data-id="${r.id}" ${r.cheques.some((c) => c.status === "new" || c.status === "fix") ? "" : "disabled"}>ارسال برای بررسی</button></div>`;
}
function coReq(id) {
  const r = R(id); if (!r) return coHome(); r.seen = true;
  const s = stage(r), w = who(r), p = r.pipe.filter((x) => x !== "done");
  let act = "";
  if (s === "needlimit") act = limitGate("svc") || `<div class="banner banner-info">${STG[s].co}</div>`;
  else if (s === "cheques") act = `<h2 class="v2-h">چک‌ها</h2>${chequeForm(r)}`;
  else if (s === "sign") act = `<div class="v2-step">${IC.case}<span class="v2-step-t">قرارداد آماده‌ی امضای شماست.</span><button class="btn btn-primary btn-sm" data-a="go" data-r="con" data-id="${r.cons.find((x) => C(x).status === "published") || r.cons[0]}">خواندن و امضا</button></div>`;
  else if (s === "deposit") { const g = gCost(r); act = `<div class="card stack"><h2 class="t-h3">پرداخت سپرده و کارمزد</h2><div class="sum-row"><span>سپرده (${fa(g.depPct)}٪، پس از ابطال برمی‌گردد)</span><b>${money(g.dep)}</b></div><div class="sum-row"><span>کارمزد</span><b>${g.fee ? money(g.fee) : "ندارد"}</b></div><div class="sum-row"><span>جمع</span><b>${money(g.dep + g.fee)}</b></div><button class="btn btn-primary btn-block" data-a="deposit" data-id="${r.id}">پرداخت از کیف پول</button></div>`; }
  else if (s === "pick") act = `<div class="card stack"><h2 class="t-h3">زمان امضای حضوری را انتخاب کنید</h2><p class="t-small t-muted">کارشناس این زمان‌ها را پیشنهاد کرده است. یکی را انتخاب کنید؛ اگر هیچ‌کدام مناسب نیست، در پیام‌ها بنویسید.</p>${r.slots.map((x, i) => `<label class="check" style="padding:10px 12px;border:1px solid var(--neutral-300);border-radius:12px"><input type="radio" name="slot" value="${i}" ${i === 0 ? "checked" : ""}> ${slotText(x)}</label>`).join("")}<button class="btn btn-primary btn-block" data-a="pick" data-id="${r.id}">ثبت زمان</button></div>`;
  else if (s === "physical") act = `<div class="card stack" style="border-color:#bfd3fb;background:#f5f8ff"><h2 class="t-h3">دعوت به امضای حضوری</h2><dl class="kv"><dt>زمان</dt><dd>${slotText(r.invite)}</dd><dt>مکان</dt><dd>${esc(S.settings.fund["نشانی صندوق"])}، واحد قراردادها</dd><dt>همراه بیاورید</dt><dd>${["کارت ملی صاحبان امضا", ...(r.service === "debt" ? ["اصل چک‌ها با ظهرنویسی"] : []), ...(r.decision?.coll || []).map((k) => k.type)].join("، ")}</dd></dl><p class="t-small t-muted">امضای دیجیتال شما ثبت شده است؛ قرارداد پس از امضای حضوری نهایی می‌شود.</p></div>`;
  else if (s.startsWith("pay")) act = payCard(r);
  else if (!w && r.service === "case") act = `<div class="card card-dark stack-sm"><span class="t-small t-muted">حد اعتباری شرکت</span><span class="t-num">${short(r.decision.limit)}</span><span class="t-small t-muted">تا ${jd(r.decision.until)}</span></div><button class="btn btn-primary btn-block" style="margin-top:12px" data-a="go" data-r="services">مشاهده‌ی خدمات</button>`;
  else if (!w) act = r.service === "guarantee" ? `<div class="banner banner-success">ضمانت‌نامه‌ی ${esc(r.gno)} صادر شد.</div>` : payCard(r);
  else act = `<div class="banner banner-info">${STG[s].co}</div>`;
  const cons = r.cons.map(C).filter((c) => !["draft", "review"].includes(c.status));
  return `${back("reqs", "درخواست‌ها")}<h1 class="v2-title">${SVC[r.service].fa}</h1><p class="v2-lead">${r.no}${r.data.amount ? " · " + short(r.data.amount) : ""}${r.data.title ? " · " + esc(r.data.title) : ""}</p>
  <div class="v2-step">${dots(r)}<span class="v2-step-t">${w ? `مرحله‌ی ${fa(Math.min(r.si + 1, p.length))} از ${fa(p.length)}: ${STG[s].fa}` : "انجام شد"}</span></div>
  <div class="v2-section">${act}</div>${s !== "cheques" ? termsGrid(r) : ""}
  ${r.service === "debt" && s !== "cheques" && r.cheques.length ? `<h2 class="v2-h">چک‌ها</h2><div class="v2-list">${r.cheques.map((c) => `<div class="v2-item"><span class="grow"><span class="v2-item-t">${esc(c.issuer)} · ${short(c.amount)}</span><span class="v2-item-s">سررسید ${jd(c.due)}</span></span>${{ ok: chip("تأیید", "success"), sent: chip("در بررسی", "info"), out: chip("بیرون"), fix: chip("اصلاح", "danger"), new: chip("تازه") }[c.status]}</div>`).join("")}</div>` : ""}
  ${cons.length ? `<h2 class="v2-h">قراردادها</h2><div class="v2-list">${cons.map((c) => `<button class="v2-item" data-a="go" data-r="con" data-id="${c.id}"><span class="grow"><span class="v2-item-t">${TPL[c.tpl].title}</span><span class="v2-item-s">${c.no}</span></span>${chip(...CON_FA[c.status])}${IC.chev}</button>`).join("")}</div>` : ""}
  <h2 class="v2-h">پیام‌ها</h2><div class="card stack-sm" style="margin-bottom:20px"><div class="thread" style="width:100%">${r.thread.length ? r.thread.map((m) => `<div class="msg ${m.from === "fund" ? "fund" : "mine"}"><div class="t-small t-muted">${m.from === "fund" ? esc(m.who) : "شما"} · ${m.at.t}</div>${esc(m.text)}</div>`).join("") : `<span class="t-small t-muted">پیامی نیست. پرسش‌تان را برای کارشناس بنویسید.</span>`}</div>
   <div class="row" style="width:100%"><input class="input grow" id="msg" placeholder="پیام به کارشناس"><button class="btn btn-secondary btn-sm" data-a="msg" data-id="${r.id}">ارسال</button></div></div>
  <h2 class="v2-h">سابقه</h2><div class="card"><ul class="tracker">${r.hist.map((h) => `<li class="done"><div>${esc(h.text)}</div><div class="t-small t-muted">${h.who ? esc(h.who) + " · " : ""}${jd(h.at.d)} ${h.at.t}</div></li>`).join("")}${w ? `<li class="current"><div>${STG[s].fa}</div><div class="t-small t-muted">${w === "company" ? "نوبت شما" : ROLES[w].fa}</div></li>` : ""}</ul></div>`;
}
function payCard(r) {
  const p = r.pay, s = stage(r), amt = p?.amount ?? payAmount(r);
  const steps = [["دستور پرداخت صادر شد", !!p], ["مدیر مالی تأیید کرد", !!p?.okBy], ["واریز شد", !!p?.track]];
  return `<div class="card stack-sm"><div class="row-between"><h2 class="t-h3">${p?.track ? "رسید پرداخت" : "پرداخت"}</h2>${p?.track ? chip("واریز شد", "success") : chip("در جریان", "info")}</div>
  <dl class="kv"><dt>مبلغ</dt><dd>${money(amt)}</dd><dt>بابت</dt><dd>${r.service === "debt" ? "ثمن خرید دین (ارزش اسمی منهای تنزیل)" : "مرحله‌ی اول تسهیلات"}</dd><dt>به حساب</dt><dd>${esc(S.org.bank)}<div class="t-small t-muted ltr">${S.org.iban}</div></dd>${p?.track ? `<dt>روش</dt><dd>${p.method}</dd><dt>شماره‌ی پیگیری</dt><dd>${esc(p.track)}</dd><dt>زمان</dt><dd>${jd(p.paidAt.d)} ${p.paidAt.t}</dd>` : ""}</dl>
  <ul class="tracker">${steps.map(([t, ok], i) => `<li class="${ok ? "done" : steps.findIndex((x) => !x[1]) === i ? "current" : "todo"}">${t}</li>`).join("")}</ul>${r.service === "debt" ? '<p class="t-small t-muted">پس از پرداخت، وصول چک‌ها در سررسید با صندوق است؛ اگر چکی برگشت بخورد، صندوق مبلغ آن را از شما مطالبه می‌کند.</p>' : ""}</div>`;
}
function coCon(id) {
  const c = C(id); if (!c) return coHome(); const r = R(c.reqId), t = TPL[c.tpl];
  const pages = Math.max(1, Math.ceil(t.text.length / 3600));
  const fwRec = S.fw.find((x) => x.conId === c.id);
  const steps = [["امضای دیجیتال", ["signed", "final"].includes(c.status)], ["انتخاب زمان و امضای حضوری", c.status === "final"], [r.service === "guarantee" ? "صدور ضمانت‌نامه" : c.framework ? "فعال‌سازی توسط مدیریت" : "پرداخت", c.framework ? fwRec?.status === "active" : !who(r)]];
  const cur = steps.findIndex((x) => !x[1]);
  return `${back("req", "درخواست", r.id)}<h1 class="v2-title">${t.title}</h1><p class="v2-lead">${c.no} · ${SVC[r.service].fa}</p>
  ${c.framework ? `<div class="banner banner-info" style="margin-bottom:16px">این «قرارداد دفعات» است: ${c.tpl === "fs" ? "یک بار بسته می‌شود، ضامنین همه‌ی خدمات بعدی را تا سقف آن تضمین می‌کنند و" : "یک سقف برای ضمانت‌نامه‌ها تعیین می‌کند و"} پس از فعال‌سازی توسط مدیریت، هر خدمت بعدی فقط با فرم درخواست و قرارداد اختصاصی انجام می‌شود.</div>` : ""}
  <div class="card" style="margin-bottom:16px"><ul class="tracker">${steps.map((x, i) => `<li class="${x[1] ? "done" : i === cur ? "current" : "todo"}">${x[0]}</li>`).join("")}</ul></div>
  <div class="card doc-card" style="margin-bottom:16px"><span class="doc-ic">PDF</span><span class="grow"><strong>متن قرارداد</strong><span class="t-small t-muted" style="display:block">${fa(pages)} صفحه · نسخه‌ی ${fa(c.versions.length || 1)}</span></span><button class="btn btn-outline btn-sm" data-a="doc" data-id="${c.id}">خواندن</button><button class="btn btn-ghost btn-sm" data-a="print" data-id="${c.id}">چاپ</button></div>
  ${c.status === "published" ? `<div class="card stack"><label class="check"><input type="checkbox" id="agree"> <span>متن قرارداد را خواندم و می‌پذیرم.</span></label><button class="btn btn-primary btn-block" data-a="sign-open" data-id="${c.id}">امضای دیجیتال</button><span class="t-small t-muted">امضا با رمز یک‌بار مصرف انجام می‌شود. پس از آن برای امضای حضوری دعوت می‌شوید.</span></div>` : ""}
  ${c.status === "signed" ? `<div class="banner banner-success">امضای دیجیتال شما ${jd(c.signedAt.d)} ساعت ${c.signedAt.t} ثبت شد.${stage(r) === "physical" ? ` امضای حضوری: ${slotText(r.invite)}.` : stage(r) === "slots" ? " کارشناس به‌زودی زمان‌های امضای حضوری را پیشنهاد می‌کند." : stage(r) === "pick" ? " زمان امضای حضوری را در صفحه‌ی درخواست انتخاب کنید." : ""}</div>` : ""}
  ${c.status === "final" ? `<div class="banner banner-success">قرارداد نهایی شده است.</div>` : ""}`;
}
function coNotes() {
  const t = S.co.ntab;
  const list = S.notes.filter((n) => t === "all" || (t === "action" ? n.kind === "action" : n.kind === "msg"));
  const ic = { action: IC.todo, msg: IC.msg, info: IC.info, done: IC.ok };
  const item = (n) => `<div class="nt${n.read ? "" : " unread"}${n.done ? " is-done" : ""}" data-a="note" data-id="${n.id}" role="button" tabindex="0"><span class="nt-ic ${n.done ? "done" : n.kind}">${n.done ? IC.ok : ic[n.kind]}</span><span class="grow"><div class="nt-t">${esc(n.title)}${n.done ? ` ${chip("✓ انجام شد", "success")}` : ""}</div><div class="nt-s">${esc(n.body)}</div><div class="nt-m">${n.at.t}${n.link?.[0] === "req" && R(n.link[1]) ? " · " + SVC[R(n.link[1]).service].fa : n.link?.[0] === "ticket" ? " · پشتیبانی" : ""}</div>${n.cta && !n.done ? `<span class="btn btn-secondary btn-sm nt-cta">${n.cta}</span>` : ""}</span>${n.read ? "" : '<span class="nt-dot" aria-label="خوانده‌نشده"></span>'}</div>`;
  if (t === "action") { const open = list.filter((n) => !n.done), done = list.filter((n) => n.done);
    return `<div class="page-title"><h1 class="t-h1">اعلان‌ها</h1></div><div class="seg2"><button data-a="set" data-k="ntab" data-v="all">همه</button><button data-a="set" data-k="ntab" data-v="action" aria-pressed="true">نیاز به اقدام</button><button data-a="set" data-k="ntab" data-v="msg">پیام‌ها</button></div>
    ${open.length ? `<div class="nt-group">در انتظار شما</div><div class="v2-list">${open.map(item).join("")}</div>` : `<div class="card empty"><span class="empty-ill">${IC.ok}</span><strong>کاری در انتظار شما نیست</strong></div>`}${done.length ? `<div class="nt-group">انجام شد</div><div class="v2-list">${done.map(item).join("")}</div>` : ""}`; }
  const un = list.filter((n) => !n.read), rd = list.filter((n) => n.read);
  return `<div class="page-title"><h1 class="t-h1">اعلان‌ها</h1>${S.notes.some((n) => !n.read) ? `<button class="btn btn-outline btn-sm" data-a="read-all">همه خوانده شد</button>` : ""}</div>
  <div class="seg2"><button data-a="set" data-k="ntab" data-v="all" aria-pressed="${t === "all"}">همه</button><button data-a="set" data-k="ntab" data-v="action" aria-pressed="${t === "action"}">نیاز به اقدام</button><button data-a="set" data-k="ntab" data-v="msg" aria-pressed="${t === "msg"}">پیام‌ها</button></div>
  ${list.length ? `${un.length ? `<div class="nt-group">تازه</div><div class="v2-list">${un.map(item).join("")}</div>` : ""}${rd.length ? `<div class="nt-group">پیش‌تر</div><div class="v2-list">${rd.map(item).join("")}</div>` : ""}` : `<div class="card empty"><span class="empty-ill">${IC.bell}</span><strong>اعلانی نیست</strong><span>هر خبر تازه‌ی درخواست‌ها و پیام کارشناسان اینجا می‌آید.</span></div>`}`;
}
function coWallet() {
  const L = S.limit;
  const fw = S.fw.filter((f) => f.status === "active");
  return `<div class="page-title"><h1 class="t-h1">دارایی</h1></div>
  <div class="card card-dark stack-sm" style="margin-bottom:16px"><span class="t-small t-muted">حد اعتباری</span>${L ? `<span class="t-num">${short(L.total - L.used)}</span><span class="t-small t-muted">مانده از ${short(L.total)} · تا ${jd(L.until)}</span><div class="progress" style="width:100%"><span style="width:${Number((L.used * 100n) / (L.total || 1n))}%"></span></div>` : `<span class="t-h3">هنوز تعیین نشده</span><span class="t-small t-muted">${caseReq() ? "پرونده‌ی اعتباری شما در بررسی است." : "با تشکیل پرونده‌ی اعتباری تعیین می‌شود."}</span>${caseReq() ? "" : '<button class="btn btn-secondary btn-sm" data-a="go" data-r="case">تشکیل پرونده‌ی اعتباری</button>'}`}</div>
  ${fw.length ? `<h2 class="v2-h">قراردادهای دفعات</h2><div class="v2-list">${fw.map((f) => `<div class="v2-item"><span class="grow"><span class="v2-item-t">${f.kind === "services" ? "خدمات مالی به دفعات" : "ضمانت‌نامه به دفعات"}</span><span class="v2-item-s">مانده ${short(f.ceiling - f.used)} از ${short(f.ceiling)} · تا ${jd(f.until)}</span></span></div>`).join("")}</div><p class="v2-note" style="margin:-12px 2px 20px">سقف قرارداد دفعات از حد اعتباری بیشتر نیست و هر برداشت از هر دو کم می‌شود.</p>` : ""}
  <h2 class="v2-h">دریافتی‌ها</h2>${S.reqs.filter((r) => r.paid).length ? `<div class="v2-list">${S.reqs.filter((r) => r.paid).map((r) => `<div class="v2-item"><span class="grow"><span class="v2-item-t">${SVC[r.service].fa}</span><span class="v2-item-s">${r.no}</span></span><b>${short(r.paid)}</b></div>`).join("")}</div>` : `<div class="card empty"><span>هنوز پرداختی نداشته‌اید.</span></div>`}`;
}
function coMore() {
  return `<div class="page-title"><h1 class="t-h1">حساب</h1></div><div class="card stack"><dl class="kv"><dt>سازمان</dt><dd>${esc(S.org.legal)}</dd><dt>شناسه‌ی ملی</dt><dd>${S.org.p["شناسه ملی شرکت"]}</dd><dt>دانش‌بنیان</dt><dd>${S.org.kb ? chip("بله", "success") : chip("خیر")}</dd><dt>حساب بانکی</dt><dd>${esc(S.org.bank)}</dd></dl></div>
  <div class="v2-list" style="margin-top:16px"><button class="v2-item" data-a="go" data-r="tickets"><span class="grow"><span class="v2-item-t">پشتیبانی (تیکت‌ها)</span><span class="v2-item-s">پرسش، پیگیری و ارسال فایل</span></span>${S.tickets.some((k) => k.status === "waiting_you") ? chip("پاسخ تازه", "warning") : ""}${IC.chev}</button></div>`;
}
const fileChips = (files) => files?.length ? `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">${files.map((f, i) => f.type?.startsWith("image/") ? `<button class="att" data-a="file" data-f="${f.key}"><img src="${f.url}" alt=""><span>${esc(f.name)}</span></button>` : `<button class="att" data-a="file" data-f="${f.key}"><span class="att-ic">📎</span><span>${esc(f.name)}</span></button>`).join("")}</div>` : "";
const msgHtml = (m, mineSide) => `<div class="msg ${m.side === mineSide ? "mine" : "fund"}"><div class="t-small t-muted">${esc(m.who)} · ${m.at.t}</div>${m.text ? `<div style="white-space:pre-wrap">${esc(m.text)}</div>` : ""}${fileChips(m.files)}</div>`;
const attachInput = (id) => `<label class="btn btn-outline btn-sm">پیوست فایل<input type="file" id="${id}" multiple hidden data-pick="${id}"></label><span class="t-small t-muted" id="${id}-n"></span>`;
function coTickets() {
  const t = S.co.ttab || "list";
  return `${back("more", "حساب")}<div class="page-title"><h1 class="t-h1">پشتیبانی</h1><button class="btn btn-secondary btn-sm" data-a="set" data-k="ttab" data-v="${t === "new" ? "list" : "new"}">${t === "new" ? "بستن" : "تیکت جدید"}</button></div>
  ${t === "new" ? `<div class="card stack" style="margin-bottom:16px"><h2 class="t-h3">تیکت جدید</h2><div class="field"><label for="tcat">موضوع</label><select class="input" id="tcat">${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
   <div class="field"><label for="treq">درخواست مرتبط</label><select class="input" id="treq"><option value="">—</option>${S.reqs.map((r) => `<option value="${r.id}">${r.no} · ${SVC[r.service].fa}</option>`).join("")}</select></div>
   <div class="field"><label for="tsub">عنوان</label><input class="input" id="tsub" value="پرسش درباره‌ی مدارک ضامن"></div><div class="field"><label for="tmsg">پیام</label><textarea class="textarea" id="tmsg">آیا گواهی کسر از حقوق ضامن دوم کافی است؟</textarea></div>
   <div class="row">${attachInput("tfile")}</div><button class="btn btn-primary btn-block" data-a="ticket-new">ارسال</button><p class="t-small t-muted">صندوق حداکثر تا یک روز کاری پاسخ می‌دهد.</p></div>` : ""}
  ${S.tickets.length ? `<div class="v2-list">${S.tickets.map((k) => `<button class="v2-item" data-a="go" data-r="ticket" data-id="${k.id}"><span class="grow"><span class="v2-item-t">${esc(k.subject)}</span><span class="v2-item-s"><span class="ltr">${k.no}</span> · ${CATS[k.cat]} · ${fa(k.msgs.length)} پیام</span></span>${chip(...TK_FA[k.status])}${IC.chev}</button>`).join("")}</div>` : `<div class="card empty"><strong>تیکتی ندارید</strong><span>برای هر پرسش درباره‌ی پرونده، تأمین مالی یا پرداخت، تیکت ثبت کنید.</span></div>`}`;
}
function coTicket(id) {
  const k = S.tickets.find((x) => x.id === id); if (!k) return coTickets();
  return `${back("tickets", "همه‌ی تیکت‌ها")}<h1 class="v2-title">${esc(k.subject)}</h1><p class="v2-lead"><span class="ltr">${k.no}</span> · ${CATS[k.cat]}${k.reqId ? ` · ${R(k.reqId).no}` : ""} · ${TK_FA[k.status][0]}</p>
  <div class="card" style="margin-bottom:16px"><div class="thread">${k.msgs.map((m) => msgHtml(m, "co")).join("")}</div></div>
  ${k.status !== "closed" ? `<div class="card stack"><textarea class="textarea" id="trep" aria-label="پیام" placeholder="پاسخ شما"></textarea><div class="row">${attachInput("trfile")}</div><div class="row"><button class="btn btn-primary" data-a="ticket-reply" data-id="${k.id}">ارسال</button><button class="btn btn-outline" data-a="ticket-close" data-id="${k.id}">بستن تیکت</button></div></div>` : `<div class="banner banner-neutral">این تیکت بسته شده است.</div>`}`;
}
function coSheet() {
  const sh = S.co.sheet; if (!sh) return "";
  const c = C(sh.id);
  if (sh.kind === "doc") return `<div class="scrim" data-a="sheet-close"><div class="sheet stack" data-stop="1"><div class="row-between"><h2 class="t-h3">${TPL[c.tpl].title}</h2><button class="btn btn-ghost btn-sm" data-a="sheet-close">بستن</button></div>${renderDoc(c, { print: true })}<button class="btn btn-outline btn-block" data-a="print" data-id="${c.id}">چاپ یا ذخیره به PDF</button></div></div>`;
  if (sh.kind === "otp") return `<div class="scrim"><div class="sheet stack" data-stop="1"><h2 class="t-h3">امضای دیجیتال</h2><p class="t-small t-muted">رمز یک‌بار مصرف به شماره‌ی مدیرعامل فرستاده شد.</p><div class="otp-hint">کد آزمایشی: ${fa("482915")}</div><input class="input input-ltr" id="otp" inputmode="numeric" placeholder="۶ رقم" value="">${sh.err ? `<span class="field-error">${sh.err}</span>` : ""}<button class="btn btn-primary btn-block" data-a="sign-ok" data-id="${c.id}">تأیید و امضا</button><button class="btn btn-ghost" data-a="sheet-close">انصراف</button></div></div>`;
  return "";
}
function coPage() {
  const { r, id } = S.co;
  const body = r === "home" ? coHome() : r === "services" ? coServices() : r === "svc" ? coSvc(id) : r === "reqs" ? coReqs() : r === "req" ? coReq(id) : r === "con" ? coCon(id) : r === "notes" ? coNotes() : r === "wallet" ? coWallet() : r === "more" ? coMore() : r === "tickets" ? coTickets() : r === "case" ? coCase() : r === "ticket" ? coTicket(id) : coHome();
  return coShell(body, r);
}

/* ------------------------------------------------------------------ staff panel */
const queue = (role) => S.reqs.filter((r) => who(r) === role);
function stShell(main, active) {
  const q = (role) => queue(role).length;
  const items = [
    [null, [["dash", "کارتابل من", q(S.role)]]],
    ["صف‌ها", [["off", "احراز هویت سازمان‌ها"], ["off", "حساب‌های بانکی"]]],
    ["اعتبارسنجی", [["cases", "پرونده‌های اعتباری"]]],
    ["خدمات", [["reqs", "درخواست‌های خدمات"], ["debt", "خرید دین"], ["vp", "معرفی‌نامه‌های معاونت"]]],
    ["قراردادها", [["cons", "قراردادها"], ["fws", "قراردادهای دفعات"], ["regs", "دفتر چک و تضامین"]]],
    ["پشتیبانی", [["support", "تیکت‌ها", S.tickets.filter((k) => k.status === "waiting_fund").length]]],
    ["تنظیمات", [["tpls", "قالب‌های قرارداد"], ["settings", "مشخصات صندوق و نرخ‌ها"]]],
  ];
  const act = (k) => (k === active || (k === "reqs" && active === "req" && S.st.filter !== "debt") || (k === "debt" && (active === "debt" || (active === "req" && S.st.filter === "debt"))) || (k === "cons" && active === "con") || (k === "tpls" && active === "tpl") || (k === "support" && active === "stchat"));
  return `<div class="layout"><aside class="side" aria-label="منوی پنل"><div class="brand">پنل صندوق پژوهش و فناوری</div>
  ${items.map(([g, it]) => `<div>${g ? `<div class="group">${g}</div>` : ""}${it.map(([k, l, n, nw]) => k === "off" ? `<a class="off" title="در این دمو نیست">${l}</a>` : `<a data-a="go" data-r="${k}" ${act(k) ? 'aria-current="page"' : ""}><span>${l}${nw ? ' <span class="new">· تازه</span>' : ""}</span>${n ? `<span class="cnt">${fa(n)}</span>` : ""}</a>`).join("")}</div>`).join("")}
  <div class="who"><div style="color:#fff">${ROLES[S.role].name}</div><div>${ROLES[S.role].fa}</div></div></aside><main class="content">${main}</main></div>`;
}
const head = (t, a = "") => `<div class="head"><h1 class="t-h1">${t}</h1>${a}</div>`;
function reqRow(r) { const w = who(r); return `<tr class="clickable" data-a="go" data-r="req" data-id="${r.id}"><td class="num">${r.no}</td><td>${esc(S.org.legal)}</td><td>${SVC[r.service].fa}${r.service === "guarantee" ? ` · ${r.data.gmode === "multi" ? "به دفعات" : "تکی"}` : ""}</td><td class="num">${r.data.amount ? short(r.data.amount) : "—"}</td><td>${STG[stage(r)].fa}</td><td>${w ? chip(w === "company" ? "شرکت" : ROLES[w].fa, w === S.role ? "warning" : w === "company" ? "neutral" : "info") : chip("پایان", "success")}</td></tr>`; }
const reqTable = (list) => list.length ? `<div class="card table-wrap"><table class="table"><thead><tr><th>شماره</th><th>شرکت</th><th>خدمت</th><th>مبلغ</th><th>مرحله</th><th>نوبت</th></tr></thead><tbody>${list.map(reqRow).join("")}</tbody></table></div>` : `<div class="card empty"><strong>موردی نیست</strong></div>`;
function stDash() {
  const mine = queue(S.role), others = Object.keys(ROLES).filter((k) => k !== S.role && queue(k).length);
  const open = S.reqs.filter((r) => who(r)).length, toSign = S.cons.filter((c) => c.status === "published").length;
  return head(`کارتابل ${ROLES[S.role].fa}`) + `<div class="kpis"><div class="card"><span class="t-small t-muted">منتظر شما</span><b>${fa(mine.length)}</b></div><div class="card"><span class="t-small t-muted">درخواست‌های باز</span><b>${fa(open)}</b></div><div class="card"><span class="t-small t-muted">قرارداد منتظر امضای شرکت</span><b>${fa(toSign)}</b></div><div class="card"><span class="t-small t-muted">حد اعتباری مصرف‌شده</span><b>${S.limit ? short(S.limit.used) : "—"}</b></div></div>
  ${mine.length ? reqTable(mine) : `<div class="card empty"><strong>کاری در کارتابل شما نیست</strong>${others.length ? `<span>کار منتظر: ${others.map((k) => `<button class="linklike" data-a="role" data-v="${k}">${ROLES[k].fa} (${fa(queue(k).length)})</button>`).join("، ")}</span>` : S.reqs.length ? "<span>نوبت شرکت است.</span>" : "<span>هنوز درخواستی ثبت نشده است. از اپ شرکت یک خدمت را درخواست کنید.</span>"}</div>`}`;
}
function stReqs(filter) {
  const list = S.reqs.filter((r) => (filter ? r.service === filter : r.service !== "case"));
  return head(filter === "case" ? "پرونده‌های اعتباری" : filter ? "خرید دین" : "درخواست‌های خدمات") + (filter === "debt" ? `<p class="mini" style="margin:-10px 0 14px">درخواست‌های خرید دین: اعتبارسنجی و سقف، کمیته، نرخ مدیر صندوق، بررسی چک‌ها، قرارداد.</p>` : "") + reqTable(list);
}
const fIn = (id, l, v = "", hint = "", ltr = false) => `<div class="field"><label for="${id}">${l}</label><input class="input${ltr ? " input-ltr" : ""}" id="${id}" value="${esc(v)}">${hint ? `<span class="field-hint">${hint}</span>` : ""}</div>`;
function cfDraft(r) {
  S.cf = S.cf || {};
  if (!S.cf[r.id]) {
    const tpl = r.service === "debt" ? "debt" : r.service === "guarantee" ? (r.data.gmode === "multi" ? "gm" : "gs") : r.service === "credit" ? (r.data.purpose === "نمونه‌سازی" ? "cq" : "cj") : r.service === "vp" ? (r.data.pref === "قرض‌الحسنه" ? (r.data.guarantor === "بدون ضامن" ? "vqn" : "vq") : (r.data.guarantor === "بدون ضامن" ? "vjn" : "vj")) : ({ "جعاله": "ij", "مشارکت مدنی": "ip", "فروش اقساطی": "ii", "قرض‌الحسنه": "iq" }[r.data.pref] || "ij");
    const amount = r.review?.amount || r.data.amount || 0n;
    S.cf[r.id] = { tpl, amount, limit: S.limit ? null : 100_000_000_000n, limitUntil: addMonths(S.today, 12), trusted: S.org.trusted && !fwOf("services") ? true : false, fwCeiling: 60_000_000_000n, fwUntil: addMonths(S.today, 12), gCeiling: 40_000_000_000n, gUntil: addMonths(S.today, 12), depAlt: false,
      ceiling: r.scoring?.ceiling ?? 20_000_000_000n, months: r.scoring?.months ?? 6, until: r.scoring?.until ?? addMonths(S.today, 2), f: {}, coll: r.service === "debt" ? {} : { "چک ضمانت با ظهرنویسی ضامنین": { on: true, amount: (amount * 130n) / 100n }, "ضامن (نفر)": { on: true, amount: "۲" } } };
  }
  const d = S.cf[r.id];
  for (const t of cfTemplates(r, d)) if (!d.f[t]) d.f[t] = defaultsFor({ ...r, data: { ...r.data, amount: t === "gm" ? d.gCeiling : d.amount } }, t);
  return d;
}
function cfTemplates(r, d) {
  const out = [];
  if (r.service !== "guarantee" && d.trusted && !S.fw.some((f) => f.kind === "services")) out.push("fs");
  if (r.service === "guarantee" && r.data.gmode === "multi") out.push("gm"); else out.push(d.tpl);
  return out;
}
function committeeForm(r) {
  const d = cfDraft(r), tpls = cfTemplates(r, d);
  const money = (k, l, hint = "") => `<div class="field"><label>${l}</label><input class="input" data-cf="${k}" data-type="money" value="${tIn(d[k])}">${hint ? `<span class="field-hint">${hint}</span>` : ""}</div>`;
  const jdate = (k, l) => `<div class="field"><label>${l}</label><input class="input" data-cf="${k}" data-type="date" value="${jd(d[k])}"></div>`;
  const plain = (k, l) => `<div class="field"><label>${l}</label><input class="input" data-cf="${k}" value="${fa(d[k])}"></div>`;
  let h = "";
  if (!S.limit) h += `<div class="banner banner-info">این معرفی‌نامه با تضامین مشخص است و به حد اعتباری نیاز ندارد.</div>`;
  else h += `<div class="banner banner-info">حد اعتباری شرکت: مانده ${short(limitLeft())} از ${short(S.limit.total)} تا ${jd(S.limit.until)}.</div>`;
  if (r.service === "debt") h += `<h3 class="t-h3 sec">شرایط خرید دین</h3><div class="fieldset-grid">${money("ceiling", "سقف خرید دین (تومان)", "ارزش اسمی چک‌ها از حد کم می‌شود.")}${plain("months", "حداکثر فاصله تا سررسید (ماه)")}${jdate("until", "اعتبار شرایط تا")}</div><p class="mini">نرخ ماهانه را پس از این مصوبه مدیر صندوق تعیین می‌کند.</p>`;
  else if (r.service === "guarantee") h += `<h3 class="t-h3 sec">ضمانت‌نامه</h3>${r.data.gmode === "multi" ? `<div class="fieldset-grid">${money("gCeiling", "سقف ضمانت‌نامه‌ها (تومان)", "از حد اعتباری بیشتر نمی‌شود.")}${jdate("gUntil", "اعتبار سقف تا")}</div>` : ""}<label class="check" style="margin-top:8px"><input type="checkbox" data-cf="depAlt" ${d.depAlt ? "checked" : ""}> سپرده‌ی جایگزین ${fa(S.settings.rates.depositAlt)}٪ بدون کارمزد (به‌جای سپرده‌ی ${fa(S.settings.rates.deposit)}٪ و کارمزد ${fa(S.settings.rates.gfee)}٪ سالانه)</label>`;
  else h += `<h3 class="t-h3 sec">قرارداد</h3><div class="fieldset-grid"><div class="field"><label>نوع قرارداد</label><select class="input" data-cf="tpl">${CONTRACT_TYPES[r.service].map((t) => `<option value="${t}" ${t === d.tpl ? "selected" : ""}>${TPL[t].title}${TPL[t].status === "draft" ? " (پیش‌نویس)" : ""}</option>`).join("")}</select>${r.service === "credit" ? '<span class="field-hint">خط اعتباری همیشه جعاله است؛ فقط نمونه‌سازی قرض‌الحسنه.</span>' : ""}</div>${money("amount", "مبلغ (تومان)")}</div>`;
  if (r.service !== "guarantee" && !S.fw.some((f) => f.kind === "services")) h += `<label class="check" style="margin-top:12px"><input type="checkbox" data-cf="trusted" ${d.trusted ? "checked" : ""}> شرکت مورد اعتماد است؛ قرارداد دفعات (خدمات مالی به دفعات) هم بسته شود</label>${d.trusted ? `<div class="fieldset-grid" style="margin-top:8px">${money("fwCeiling", "سقف قرارداد دفعات (تومان)", "سقف «قرارداد»؛ از حد اعتباری بیشتر نیست و هر برداشت از هر دو کم می‌شود.")}${jdate("fwUntil", "اعتبار تا")}</div><p class="mini">پس از امضای حضوری، مدیریت صندوق قرارداد دفعات را فعال می‌کند.</p>` : ""}`;
  for (const t of tpls) {
    const fl = committeeFields(t); if (!fl.length) continue;
    h += `<h3 class="t-h3 sec">اعداد قرارداد ${TPL[t].title}</h3><div class="fieldset-grid">${fl.map((l) => `<div class="field"><label>${l.replace(" (عدد)", "")}${isMoney(l) ? " (تومان)" : ""}</label><input class="input" data-cff="${t}|${l}" value="${isMoney(l) ? tIn(d.f[t][l]) : esc(fa(d.f[t][l] ?? ""))}"></div>`).join("")}</div>`;
  }
  if (r.service !== "debt") h += `<h3 class="t-h3 sec">تضامین</h3><p class="mini">نوع تضمین برای هر قرارداد می‌تواند فرق کند.</p><div class="coll">${COLL.map((k) => { const v = d.coll[k] || {}; return `<div class="row" style="gap:6px;flex-wrap:nowrap"><label class="check" style="flex:1"><input type="checkbox" data-coll="${k}|on" ${v.on ? "checked" : ""}> ${k}</label>${v.on ? `<input class="input" style="width:130px;min-height:34px" data-coll="${k}|amount" value="${typeof v.amount === "bigint" ? tIn(v.amount) : esc(fa(v.amount ?? ""))}" placeholder="${/طلا|نفر/.test(k) ? "مقدار" : "مبلغ (تومان)"}">` : ""}</div>`; }).join("")}</div>`;
  const err = cfError(r, d);
  return `${h}${err ? `<div class="banner banner-danger" style="margin-top:12px">${err}</div>` : ""}<div class="row" style="margin-top:14px"><button class="btn btn-primary" data-a="committee" data-id="${r.id}" ${err ? "disabled" : ""}>ثبت مصوبه با رمز یک‌بار مصرف</button><span class="mini">مصوبه پس از ثبت قفل است؛ اعداد آن در قرارداد قابل تغییر نیست.</span></div>`;
}
function cfError(r, d) {
  const noLimitOk = r.service === "vp" && !String(r.data.mode || "").startsWith("با حد");
  if (!S.limit && !noLimitOk) return "حد اعتباری شرکت هنوز تعیین نشده است.";
  const lim = S.limit ? S.limit.total : 10n ** 18n, left = S.limit ? limitLeft() : 10n ** 18n;
  for (const t of cfTemplates(r, d)) for (const l of committeeFields(t)) { const v = d.f[t]?.[l]; if (v === "" || v === undefined || v === null || v === 0n) return `«${l.replace(" (عدد)", "")}» را وارد کنید؛ اعداد مصوبه در قرارداد قفل می‌شوند.`; }
  if (d.trusted && d.fwCeiling > lim) return "سقف قرارداد دفعات نمی‌تواند از حد اعتباری بیشتر باشد.";
  if (r.service === "guarantee" && r.data.gmode === "multi" && d.gCeiling > lim) return "سقف ضمانت‌نامه‌ها نمی‌تواند از حد اعتباری بیشتر باشد.";
  if (r.service === "debt" && d.ceiling > left) return "سقف خرید دین از مانده‌ی حد اعتباری بیشتر است.";
  if (!["debt", "guarantee"].includes(r.service) && d.amount > left) return "مبلغ از مانده‌ی حد اعتباری بیشتر است.";
  return "";
}
function stAction(r) {
  const s = stage(r), w = who(r);
  if (!w) return `<div class="card"><div class="banner banner-success">این درخواست تمام شده است.</div></div>`;
  if (w !== S.role) return `<div class="card stack-sm"><strong>${STG[s].fa}</strong><span class="mini">نوبت ${w === "company" ? "شرکت" : ROLES[w].fa} است.</span>${w !== "company" ? `<button class="btn btn-outline btn-sm" data-a="role" data-v="${w}">رفتن به نقش ${ROLES[w].fa}</button>` : ""}</div>`;
  const box = (t, body) => `<div class="card act"><div class="card-head"><h2 class="t-h3">${t}</h2>${chip("نوبت شما", "warning")}</div>${body}</div>`;
  if (s === "casereview") return box("بررسی پرونده و پیشنهاد حد", `<dl class="kv"><dt>تأمین مالی موردنیاز</dt><dd>${short(r.data.amount)}</dd><dt>مدارک</dt><dd>${r.data.files?.length ? fileChips(r.data.files) : "صورت‌های مالی، گردش حساب و اظهارنامه (نمونه)"}</dd><dt>امتیاز اعتباری (روش صندوق)</dt><dd>B+ · ریسک متوسط</dd></dl><div class="fieldset-grid" style="margin-top:10px">${fIn("climit", "حد پیشنهادی (تومان)", tIn(r.data.amount))}${fIn("cuntil", "اعتبار تا", jd(addMonths(S.today, 12)))}</div><button class="btn btn-primary" style="margin-top:12px" data-a="case-review" data-id="${r.id}">ارسال برای تصمیم مدیر صندوق</button>`);
  if (s === "casedecide") return box("تصمیم حد اعتباری", `<dl class="kv"><dt>پیشنهاد کارشناس</dt><dd>${short(r.caseProp.limit)} تا ${jd(r.caseProp.until)}</dd></dl>${fIn("dlimit", "حد مصوب (تومان)", tIn(r.caseProp.limit))}<button class="btn btn-primary" style="margin-top:12px" data-a="case-decide" data-id="${r.id}">تأیید و ابلاغ به شرکت</button>`);
  if (s === "needlimit") return `<div class="card stack-sm"><strong>${STG[s].fa}</strong><span class="mini">این معرفی‌نامه با حد اعتباری صندوق است؛ درخواست پس از تعیین حد اعتباری شرکت ادامه پیدا می‌کند.</span></div>`;
  if (s === "scoring") return box("اعتبارسنجی و پیشنهاد سقف خرید دین", `<div class="fieldset-grid">${fIn("ceil", "سقف پیشنهادی (تومان)", tIn(r.data.amount + r.data.amount / 4n))}${fIn("mon", "حداکثر فاصله تا سررسید (ماه)", "۶")}${fIn("until", "اعتبار شرایط تا", jd(addMonths(S.today, 2)))}</div><div class="field" style="margin-top:10px"><label for="note">خلاصه‌ی ارزیابی</label><textarea class="textarea" id="note">گردش حساب و سابقه‌ی چک‌های شرکت بررسی شد؛ صادرکنندگان معتبرند.</textarea></div><button class="btn btn-primary" style="margin-top:12px" data-a="scoring" data-id="${r.id}">ارسال به کمیته</button>`);
  if (s === "review") return box(r.service === "guarantee" ? "بررسی درخواست ضمانت‌نامه" : "بررسی و پیشنهاد به کمیته", `<div class="fieldset-grid">${r.service !== "guarantee" ? fIn("amt", "مبلغ پیشنهادی (تومان)", tIn(r.data.amount)) : ""}</div><div class="field" style="margin-top:10px"><label for="note">خلاصه‌ی ارزیابی</label><textarea class="textarea" id="note">${r.service === "guarantee" ? "نامه‌ی کارفرما و قرارداد اصلی بررسی شد." : "طرح و توان بازپرداخت شرکت بررسی شد."}</textarea></div><button class="btn btn-primary" style="margin-top:12px" data-a="review" data-id="${r.id}">ارسال به کمیته</button>`);
  if (s === "committee") return box("ثبت مصوبه‌ی کمیته", committeeForm(r));
  if (s === "rate") return box("تعیین نرخ ماهانه‌ی خرید دین", `${fIn("rate", "نرخ ماهانه (٪)", fa(S.settings.rates.debtRate))}<p class="mini" style="margin-top:8px">ثمن = مبلغ چک − مبلغ × نرخ × روزهای مانده ÷ ۳۰. نمونه: چک ۴۵۰ میلیونی با ۴۵ روز مانده و نرخ ۳٪ → تنزیل ۲۰٫۲۵ میلیون.</p><button class="btn btn-primary" style="margin-top:10px" data-a="rate" data-id="${r.id}">ثبت نرخ و اطلاع به شرکت</button>`);
  if (s === "chkreview") return box("بررسی چک‌ها", `<div class="table-wrap"><table class="table chq-review"><thead><tr><th>تصویر</th><th>صادرکننده · بانک · صیادی</th><th>سررسید</th><th>مبلغ · ثمن</th><th>نتیجه</th></tr></thead><tbody>${r.cheques.filter((c) => c.status === "sent").map((c) => { const p = price(r, c); return `<tr><td>${c.img ? `<img class="chq-pic" src="${c.img}" alt="">` : `<span class="chq-pic">بدون تصویر</span>`}</td><td>${esc(c.issuer)}<div class="mini">${esc(c.bank)} · ${fa(c.sayad)}</div></td><td>${jd(c.due)}<div class="mini">${fa(p.days)} روز${p.days > r.decision.months * 31 ? ' · <span style="color:#991b1b">بیش از سقف مدت</span>' : ""}</div></td><td>${short(c.amount)}<div class="mini">ثمن ${short(p.price)}</div></td><td><select class="input" data-v="${c.id}|verdict"><option value="ok">تأیید</option><option value="fix" ${!c.img || p.days > r.decision.months * 31 ? "selected" : ""}>برگشت برای اصلاح</option><option value="out">حذف از قرارداد</option></select><input class="input" style="margin-top:4px" data-v="${c.id}|reason" placeholder="دلیل (برای شرکت)" value="${!c.img ? "تصویر چک بارگذاری نشده است." : p.days > r.decision.months * 31 ? "سررسید از سقف مدت بیشتر است." : ""}"></td></tr>`; }).join("")}</tbody></table></div><button class="btn btn-primary" style="margin-top:12px" data-a="chk" data-id="${r.id}">ثبت نتیجه</button>`);
  if (s === "draft") { const cs = r.cons.map(C); const ready = cs.every((c) => !missingOf(c).length && c.versions.length); return box("تکمیل قرارداد", `<ul class="list">${cs.map((c) => { const m = missingOf(c).length; return `<li><span class="grow"><strong>${TPL[c.tpl].title}</strong><div class="mini">${c.no} · ${m ? `${fa(m)} فیلد خالی` : "همه‌ی فیلدها پر است"} · ${c.versions.length ? `نسخه‌ی ${fa(c.versions.length)} در پرونده` : "هنوز ذخیره نشده"}</div></span><button class="btn btn-secondary btn-sm" data-a="go" data-r="con" data-id="${c.id}">باز کردن سازنده</button></li>`; }).join("")}</ul>${r.backNote ? `<div class="banner banner-warning">یادداشت مدیر اعتبارات: ${esc(r.backNote)}</div>` : ""}<button class="btn btn-primary" style="margin-top:10px" data-a="send-approval" data-id="${r.id}" ${ready ? "" : "disabled"}>ارسال برای تأیید مدیر اعتبارات</button>${ready ? "" : '<p class="mini">هر قرارداد باید کامل و دست‌کم یک بار در پرونده ذخیره شده باشد.</p>'}`); }
  if (s === "approve") return box("تأیید قرارداد (نفر دوم)", `<ul class="list">${r.cons.map(C).map((c) => `<li><span class="grow"><strong>${TPL[c.tpl].title}</strong><div class="mini">${c.no} · تهیه: ${esc(c.by)} (کارشناس اعتبارات) · نسخه‌ی ${fa(c.versions.length)}</div></span><button class="btn btn-outline btn-sm" data-a="go" data-r="con" data-id="${c.id}">بازبینی</button><button class="btn btn-ghost btn-sm" data-a="print-st" data-id="${c.id}">چاپ</button></li>`).join("")}</ul><p class="mini">تهیه‌کننده و تأییدکننده دو نفر متفاوت‌اند.</p><div class="field" style="margin-top:8px"><label for="back">یادداشت (برای برگشت)</label><input class="input" id="back"></div><div class="row" style="margin-top:10px"><button class="btn btn-primary" data-a="approve" data-id="${r.id}">تأیید و انتشار برای امضای شرکت</button><button class="btn btn-outline" data-a="approve-back" data-id="${r.id}">برگشت به کارشناس</button></div>`);
  if (s === "slots") { const days = []; let x = T.addDays(S.today, 2); while (days.length < 3) { const wd = new Date(x + "T12:00:00Z").getUTCDay(); if (wd !== 4 && wd !== 5) days.push(x); x = T.addDays(x, 1); } const times = [["۰۹:۰۰", "۱۰:۳۰"], ["۱۱:۰۰", "۱۲:۳۰"], ["۱۰:۰۰", "۱۱:۳۰"]];
    return box("پیشنهاد زمان امضای حضوری", `<p class="mini">چند زمان و بازه پیشنهاد کنید؛ شرکت یکی را انتخاب می‌کند. ردیف خالی نادیده گرفته می‌شود.</p><div class="table-wrap"><table class="table"><thead><tr><th>تاریخ</th><th>از ساعت</th><th>تا ساعت</th></tr></thead><tbody>${[0, 1, 2, 3].map((i) => `<tr><td><input class="input" id="sd${i}" value="${days[i] ? jd(days[i]) : ""}" placeholder="۱۴۰۵/۱۰/۰۵"></td><td><input class="input" id="sf${i}" value="${times[i]?.[0] ?? ""}"></td><td><input class="input" id="st${i}" value="${times[i]?.[1] ?? ""}"></td></tr>`).join("")}</tbody></table></div><button class="btn btn-primary" style="margin-top:12px" data-a="slots" data-id="${r.id}">ارسال زمان‌ها برای شرکت</button>`); }
  if (s === "activate") { const f = S.fw.find((x) => r.cons.includes(x.conId)); return box("فعال‌سازی قرارداد دفعات", `<dl class="kv"><dt>نوع</dt><dd>${f.kind === "services" ? "خدمات مالی به دفعات" : "ضمانت‌نامه به دفعات"}</dd><dt>سقف</dt><dd>${short(f.ceiling)} (حد اعتباری: ${short(S.limit.total)})</dd><dt>اعتبار تا</dt><dd>${jd(f.until)}</dd><dt>امضاها</dt><dd>دیجیتال و حضوری ثبت شده؛ تضامین تحویل شده</dd></dl><p class="mini" style="margin-top:8px">پس از فعال‌سازی، خدمات بعدی شرکت تا این سقف فقط با فرم درخواست و قرارداد اختصاصی انجام می‌شود و هر برداشت از حد و از این قرارداد کم می‌شود.</p><button class="btn btn-primary" style="margin-top:12px" data-a="activate" data-id="${r.id}">فعال‌سازی</button>`); }
  if (s === "physical") { const items = ["امضای حضوری همه‌ی قراردادها", ...(r.service === "debt" ? ["اصل چک‌ها با ظهرنویسی"] : []), ...(r.decision?.coll || []).map((k) => `دریافت ${k.type}`)]; return box("امضای حضوری و تحویل تضامین", `<p class="mini">زمان انتخاب‌شده‌ی شرکت: ${slotText(r.invite)}</p><div class="stack-sm">${items.map((x, i) => `<label class="check"><input type="checkbox" class="phy" checked> ${x}</label>`).join("")}</div><button class="btn btn-primary" style="margin-top:12px" data-a="physical" data-id="${r.id}">ثبت امضای حضوری</button>`); }
  if (s === "check") { const f = fwOf("guarantee"); return box("کنترل با سقف ضمانت‌نامه‌ها", `<dl class="kv"><dt>مبلغ درخواست</dt><dd>${short(r.data.amount)}</dd><dt>مانده‌ی سقف</dt><dd>${short(f.ceiling - f.used)}</dd><dt>مانده‌ی حد اعتباری</dt><dd>${short(limitLeft())}</dd></dl>${r.data.amount > f.ceiling - f.used ? `<div class="banner banner-danger" style="margin-top:8px">مبلغ از مانده‌ی سقف بیشتر است.</div>` : `<button class="btn btn-primary" style="margin-top:12px" data-a="check" data-id="${r.id}">تأیید و اعلام هزینه به شرکت</button>`}`); }
  if (s === "issue") return box("صدور ضمانت‌نامه", `${fIn("gno", "شماره‌ی ضمانت‌نامه", `ض/${fa(1405)}/${fa(pad3(S.reg.filter((x) => x.kind === "guarantee").length + 101))}`)}<button class="btn btn-primary" style="margin-top:12px" data-a="issue" data-id="${r.id}">ثبت صدور</button>`);
  const payKv = () => { const t = r.service === "debt" ? chequeTotals(r, true) : null; return `<dl class="kv"><dt>بابت</dt><dd>${r.service === "debt" ? "ثمن خرید دین" : "مرحله‌ی اول تسهیلات"} · ${r.no}</dd>${t ? `<dt>ارزش اسمی چک‌ها</dt><dd>${money(t.face)}</dd><dt>تنزیل (${fa(r.decision.rate)}٪ ماهانه)</dt><dd>${money(t.disc)}</dd>` : ""}<dt>مبلغ پرداخت</dt><dd><strong>${money(payAmount(r))}</strong></dd><dt>به حساب تأییدشده‌ی شرکت</dt><dd>${esc(S.org.bank)}<div class="mini ltr">${S.org.iban}</div></dd>${r.pay ? `<dt>دستور پرداخت</dt><dd>${r.pay.no} · ${r.pay.method} · صادرکننده: ${esc(r.pay.by)}</dd>` : ""}${r.pay?.okBy ? `<dt>تأیید</dt><dd>${esc(r.pay.okBy)} · مدیر مالی</dd>` : ""}</dl>`; };
  if (s === "payorder") return box("صدور دستور پرداخت", `${payKv()}<div class="field" style="margin-top:10px"><label for="pm">روش انتقال</label><select class="input" id="pm"><option>ساتنا</option><option>پایا</option></select><span class="field-hint">پیش‌شرط‌ها: امضای حضوری ثبت شده${r.service === "debt" ? "، اصل چک‌ها با ظهرنویسی تحویل شده" : "، تضامین تحویل شده"}.</span></div><button class="btn btn-primary" style="margin-top:12px" data-a="payorder" data-id="${r.id}">صدور دستور پرداخت</button>`);
  if (s === "payok") return box("تأیید دستور پرداخت (نفر دوم)", `${payKv()}<p class="mini" style="margin-top:8px">صادرکننده و تأییدکننده دو نفر متفاوت‌اند.</p><div class="field" style="margin-top:8px"><label for="pback">یادداشت (برای برگشت)</label><input class="input" id="pback"></div><div class="row" style="margin-top:10px"><button class="btn btn-primary" data-a="payok" data-id="${r.id}">تأیید</button><button class="btn btn-outline" data-a="payback" data-id="${r.id}">برگشت به کارشناس مالی</button></div>`);
  if (s === "payexec") return box("واریز و ثبت رسید", `${payKv()}${fIn("ptrack", "شماره‌ی پیگیری بانک", `${r.pay.method === "ساتنا" ? "STN" : "PYA"}-${en(S.today).replace(/-/g, "")}-${(4000 + S.seq).toString()}`, "", true)}<p class="mini" style="margin-top:8px">با ثبت، سند پرداخت در دفتر کل زده می‌شود و رسید برای شرکت فرستاده می‌شود.</p><button class="btn btn-primary" style="margin-top:12px" data-a="payexec" data-id="${r.id}">ثبت واریز</button>`);
  return "";
}
function stReq(id) {
  const r = R(id); if (!r) return stDash();
  const d = r.decision;
  return head(`${SVC[r.service].fa} · ${r.no}`, chip(STG[stage(r)].fa, who(r) ? "info" : "success")) + `<div class="two"><div class="stack">${stAction(r)}
  ${r.service === "debt" && r.cheques.length && stage(r) !== "chkreview" ? `<div class="card"><div class="card-head"><h2 class="t-h3">چک‌ها</h2><span class="mini">ارزش اسمی تأییدشده ${short(chequeTotals(r, true).face)}</span></div><div class="table-wrap"><table class="table"><thead><tr><th>صادرکننده</th><th>سررسید</th><th>مبلغ</th><th>وضعیت</th></tr></thead><tbody>${r.cheques.map((c) => `<tr><td>${esc(c.issuer)}</td><td>${jd(c.due)}</td><td>${short(c.amount)}</td><td>${{ ok: chip("تأیید", "success"), fix: chip("برگشت برای اصلاح", "danger"), out: chip("بیرون از قرارداد"), sent: chip("فرستاده شد", "info"), new: chip("پیش‌نویس شرکت") }[c.status]}${c.reason && c.status === "fix" ? `<div class="mini">${esc(c.reason)}</div>` : ""}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
  ${r.cons.length ? `<div class="card"><h2 class="t-h3" style="margin-bottom:6px">قراردادها</h2><ul class="list">${r.cons.map(C).map((c) => `<li><span class="grow">${TPL[c.tpl].title}<div class="mini">${c.no}${c.framework ? " · دفعات" : ""}</div></span>${chip(...CON_ST[c.status])}<button class="btn btn-ghost btn-sm" data-a="go" data-r="con" data-id="${c.id}">باز کردن</button></li>`).join("")}</ul></div>` : ""}
  <div class="card"><h2 class="t-h3" style="margin-bottom:8px">سابقه</h2><ul class="tracker">${r.hist.map((h) => `<li class="done"><div>${esc(h.text)}</div><div class="mini">${h.who ? esc(h.who) + " · " : ""}${h.at.t}</div></li>`).join("")}${who(r) ? `<li class="current">${STG[stage(r)].fa}<div class="mini">${who(r) === "company" ? "شرکت" : ROLES[who(r)].fa}</div></li>` : ""}</ul></div></div>
  <div class="stack"><div class="card"><h2 class="t-h3" style="margin-bottom:8px">خلاصه</h2><dl class="kv"><dt>شرکت</dt><dd>${esc(S.org.legal)}</dd><dt>دانش‌بنیان</dt><dd>${S.org.kb ? "بله" : "خیر"}</dd><dt>مورد اعتماد</dt><dd>${S.org.trusted ? "بله" : "خیر"}</dd><dt>مبلغ درخواست</dt><dd>${r.data.amount ? short(r.data.amount) : "—"}</dd>${r.data.title ? `<dt>عنوان</dt><dd>${esc(r.data.title)}</dd>` : ""}${r.service === "guarantee" ? `<dt>نوع</dt><dd>${esc(r.data.gtype)} · ${r.data.gmode === "multi" ? "به دفعات" : "تکی"}</dd><dt>ذی‌نفع</dt><dd>${esc(r.data.beneficiary)}</dd><dt>سررسید</dt><dd>${jd(r.data.due)}</dd>` : ""}<dt>حد اعتباری</dt><dd>${S.limit ? `مانده ${short(limitLeft())} از ${short(S.limit.total)}` : "تعیین نشده"}</dd>${fwOf("services") ? `<dt>خدمات مالی به دفعات</dt><dd>مانده ${short(fwOf("services").ceiling - fwOf("services").used)}</dd>` : ""}${d ? `<dt>مصوبه</dt><dd>${esc(r.service === "debt" ? `سقف ${short(d.ceiling)} · ${fa(d.months)} ماه${d.rate ? ` · ${fa(d.rate)}٪ ماهانه` : ""}` : decisionLine(r))}</dd>` : ""}</dl></div>
  <div class="card stack-sm"><h2 class="t-h3">پیام به شرکت</h2><div class="thread" style="width:100%">${r.thread.map((m) => `<div class="msg ${m.from === "fund" ? "mine" : "fund"}"><div class="mini">${m.from === "fund" ? esc(m.who) : "شرکت"} · ${m.at.t}</div>${esc(m.text)}</div>`).join("") || '<span class="mini">پیامی نیست.</span>'}</div><textarea class="textarea" id="smsg" style="min-height:64px" placeholder="پیام برای شرکت؛ در اعلان‌های شرکت نشان داده می‌شود"></textarea><button class="btn btn-secondary btn-sm" data-a="smsg" data-id="${r.id}">ارسال به شرکت</button></div></div></div>`;
}
function stCon(id) {
  const c = C(id); if (!c) return stDash(); const r = R(c.reqId);
  const canEdit = c.status === "draft" && S.role === "expert";
  const fs = fieldsOf(c); const miss = fs.filter((f) => f.missing && f.src !== "rows").length;
  const grp = GROUPS.map(([g, title, kind]) => { const list = fs.filter((f) => f.src === g); if (!list.length) return ""; return `<div class="fgroup"><h3>${title}<span class="src src-${kind}">${kind === "lock" ? "قفل" : kind === "man" ? "دستی" : "خودکار"}</span></h3>${list.map((f) => { const ed = canEdit && EDITABLE.has(f.src); const v = Array.isArray(f.value) ? `${fa(f.value.length)} ردیف` : f.value; return `<div class="frow"><label title="${esc(f.label)}">${esc(f.label)}</label><input class="input${f.missing && f.src !== "rows" ? " miss" : ""}" ${ed ? `data-f="${esc(f.label)}"` : "readonly"} value="${esc(v)}"></div>`; }).join("")}</div>`; }).join("");
  return head(`${TPL[c.tpl].title} · ${c.no}`, `<span class="row">${chip(...CON_ST[c.status])}<button class="btn btn-outline btn-sm" data-a="go" data-r="req" data-id="${r.id}">درخواست ${r.no}</button></span>`) +
  `<p class="mini" style="margin:-12px 0 12px">تهیه: ${c.by ? esc(c.by) : ROLES.expert.name} · کارشناس اعتبارات${c.approvedBy ? ` · تأیید: ${esc(c.approvedBy)} · مدیر اعتبارات` : ""}</p>
  <div class="builder"><div class="stack"><div class="card"><div class="card-head"><h2 class="t-h3">فیلدهای قرارداد</h2><span class="mini" id="miss">${miss ? `${fa(miss)} فیلد خالی` : "همه پر است"}</span></div>${grp}</div>
  <div class="card stack-sm"><div class="row">${canEdit ? `<button class="btn btn-primary btn-sm" data-a="save" data-id="${c.id}">ذخیره در پرونده</button>` : ""}<button class="btn btn-outline btn-sm" data-a="print-st" data-id="${c.id}">چاپ</button><button class="btn btn-outline btn-sm" data-a="word" data-id="${c.id}">دریافت فایل Word</button></div>
  <h3 class="t-h3" style="margin-top:6px">فایل‌های پرونده</h3>${c.versions.length ? `<ul class="list files">${[...c.versions].reverse().map((v) => `<li><span class="grow">نسخه‌ی ${fa(v.v)}<div class="mini">${esc(v.by)} · ${jd(v.at.d)} ${v.at.t}</div></span><button class="btn btn-ghost btn-sm" data-a="print-st" data-id="${c.id}" data-ver="${v.v}">چاپ</button><button class="btn btn-ghost btn-sm" data-a="word" data-id="${c.id}" data-ver="${v.v}">Word</button></li>`).join("")}</ul>` : '<span class="mini">هنوز نسخه‌ای ذخیره نشده است.</span>'}</div></div>
  <div class="preview" id="pv">${renderDoc(c)}</div></div>`;
}
function stCons() {
  return head("قراردادها") + (S.cons.length ? `<div class="card table-wrap"><table class="table"><thead><tr><th>شماره</th><th>قرارداد</th><th>درخواست</th><th>وضعیت</th><th>نسخه‌ها</th></tr></thead><tbody>${S.cons.map((c) => `<tr class="clickable" data-a="go" data-r="con" data-id="${c.id}"><td class="num">${c.no}</td><td>${TPL[c.tpl].title}${c.framework ? " · دفعات" : ""}</td><td>${R(c.reqId).no}</td><td>${chip(...CON_ST[c.status])}</td><td>${fa(c.versions.length)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card empty"><strong>هنوز قراردادی ساخته نشده است</strong><span>قرارداد با ثبت مصوبه‌ی کمیته ساخته می‌شود.</span></div>`);
}
function stFws() {
  const L = S.limit;
  return head("قراردادهای دفعات") + `<div class="banner banner-info" style="margin-bottom:14px">حد اعتباری سقف «توان» شرکت است و قرارداد دفعات سقف «قرارداد» آن. سقف قرارداد دفعات از حد بیشتر نمی‌شود و هر برداشت هم از حد و هم از آن کم می‌شود. قرارداد دفعات پس از امضای حضوری با فعال‌سازی مدیریت صندوق به کار می‌افتد.</div>
  ${L ? `<div class="card" style="margin-bottom:12px"><strong>حد اعتباری ${esc(S.org.legal)}</strong><div class="mini">مصرف ${short(L.used)} از ${short(L.total)} · تا ${jd(L.until)}</div><div class="progress" style="margin-top:6px"><span style="width:${Number((L.used * 100n) / L.total)}%"></span></div></div>` : ""}
  ${S.fw.length ? `<div class="card table-wrap"><table class="table"><thead><tr><th>نوع</th><th>سقف</th><th>مصرف</th><th>مانده</th><th>تا</th><th>برداشت‌ها</th><th>وضعیت</th></tr></thead><tbody>${S.fw.map((f) => `<tr><td>${f.kind === "services" ? "خدمات مالی به دفعات" : "ضمانت‌نامه به دفعات"}</td><td>${short(f.ceiling)}</td><td>${short(f.used)}</td><td>${short(f.ceiling - f.used)}</td><td>${jd(f.until)}</td><td>${f.draws.map((x) => `${R(x.reqId).no}: ${short(x.amount)}`).join("، ") || "—"}</td><td>${f.status === "active" ? chip(`فعال · ${esc(f.activatedBy || "")}`, "success") : f.status === "signed" ? chip("منتظر فعال‌سازی مدیریت", "warning") : chip("منتظر امضا", "neutral")}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card empty"><strong>قرارداد دفعاتی نیست</strong><span>کمیته برای شرکت مورد اعتماد خدمات مالی به دفعات، و برای ضمانت‌نامه‌ی به دفعات سقف ضمانت تعیین می‌کند؛ مدیریت آن را فعال می‌کند.</span></div>`}`;
}
function stRegs() {
  const t = S.st.tab, kinds = { chq: "cheque", coll: "coll", g: "guarantee" };
  const list = S.reg.filter((x) => x.kind === kinds[t]);
  return head("دفتر چک و تضامین") + `<div class="tabs" role="tablist" style="margin-bottom:14px">${[["chq", "چک‌ها"], ["coll", "وثایق و ضامنین"], ["g", "ضمانت‌نامه‌ها"]].map(([k, l]) => `<button class="tab" role="tab" aria-selected="${t === k}" data-a="tab" data-v="${k}">${l}</button>`).join("")}</div>` +
  (list.length ? `<div class="card table-wrap"><table class="table"><thead><tr><th>نقش</th><th>درخواست</th><th>${t === "g" ? "ذی‌نفع" : t === "coll" ? "نوع" : "صادرکننده"}</th><th>سررسید</th><th>مبلغ</th><th>وضعیت</th></tr></thead><tbody>${list.map((x) => `<tr><td>${esc(x.role)}${x.no ? ` · ${esc(x.no)}` : ""}</td><td>${R(x.reqId).no}</td><td>${esc(x.issuer)}</td><td>${x.due ? jd(x.due) : "—"}</td><td>${typeof x.amount === "bigint" ? short(x.amount) : esc(fa(x.amount ?? "—"))}</td><td>${chip(x.status, "info")}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card empty"><span>موردی ثبت نشده است. ثبت با امضای حضوری یا صدور ضمانت‌نامه انجام می‌شود.</span></div>`);
}
function stTpls() {
  const cnt = (id) => { const ls = labelsOf(id); const k = (g) => ls.filter((l) => classify(l) === g).length; return { auto: k("system") + k("fund") + k("company") + k("req") + k("auto") + k("rows"), lock: k("committee"), man: k("party") + k("manual") }; };
  return head("قالب‌های قرارداد", `<button class="btn btn-outline btn-sm" disabled>بارگذاری نسخه‌ی جدید (.docx)</button>`) + `<div class="card table-wrap"><table class="table"><thead><tr><th>قالب</th><th>عقد</th><th>نسخه</th><th>فیلدهای خودکار</th><th>از کمیته</th><th>دستی</th><th>وضعیت</th></tr></thead><tbody>${window.TEMPLATES.map((t) => { const n = cnt(t.id); return `<tr class="clickable" data-a="go" data-r="tpl" data-id="${t.id}"><td>${t.title}</td><td>${t.aqd}</td><td>${fa(t.version || "۰٫۱")}</td><td>${fa(n.auto)}</td><td>${fa(n.lock)}</td><td>${fa(n.man)}</td><td>${t.status === "draft" ? chip("پیش‌نویس · بررسی حقوقی", "warning") : chip("فعال", "success")}</td></tr>`; }).join("")}</tbody></table></div>`;
}
function stTpl(id) {
  const t = TPL[id]; const ls = labelsOf(id);
  const name = Object.fromEntries(GROUPS.map(([g, n]) => [g, n]));
  return head(t.title, `<button class="btn btn-outline btn-sm" data-a="go" data-r="tpls">همه‌ی قالب‌ها</button>`) + `<div class="two"><div class="card table-wrap"><table class="table"><thead><tr><th>فیلد</th><th>منبع</th></tr></thead><tbody>${ls.map((l) => `<tr><td>${esc(l)}</td><td>${name[classify(l)]}</td></tr>`).join("")}</tbody></table></div><div class="card"><h2 class="t-h3" style="margin-bottom:8px">متن قالب</h2><div class="tpl-text">${esc(t.text)}</div></div></div>`;
}
function stSettings() {
  return head("مشخصات صندوق و نرخ‌ها") + `<div class="two"><div class="card"><h2 class="t-h3" style="margin-bottom:10px">مشخصات صندوق و داور</h2><p class="mini" style="margin-bottom:10px">این مقادیر خودکار در همه‌ی قراردادها می‌نشیند.</p><div class="fieldset-grid">${Object.entries(S.settings.fund).map(([k, v]) => `<div class="field"><label>${k}</label><input class="input" data-set="${esc(k)}" value="${esc(v)}"></div>`).join("")}</div></div>
  <div class="card"><h2 class="t-h3" style="margin-bottom:10px">نرخ‌های پیش‌فرض</h2><dl class="kv"><dt>وجه التزام روزانه</dt><dd>${fa(S.settings.rates.penaltyDaily)} در هزار</dd><dt>خسارت تأخیر قرض‌الحسنه</dt><dd>${fa(S.settings.rates.qardLate)}٪ سالانه</dd><dt>سپرده‌ی ضمانت‌نامه</dt><dd>${fa(S.settings.rates.deposit)}٪</dd><dt>سپرده‌ی جایگزین</dt><dd>${fa(S.settings.rates.depositAlt)}٪ بدون کارمزد</dd><dt>کارمزد ضمانت‌نامه</dt><dd>${fa(S.settings.rates.gfee)}٪ سالانه</dd><dt>نرخ پیش‌فرض خرید دین</dt><dd>${fa(S.settings.rates.debtRate)}٪ ماهانه</dd></dl><p class="mini" style="margin-top:8px">پیش‌فرض‌ها فقط پیشنهادند؛ کمیته برای هر شرکت عدد خودش را تعیین و قفل می‌کند.</p></div></div>`;
}
function stVp() {
  const t = S.st.vtab || "list";
  return head("معرفی‌نامه‌های معاونت علمی و فناوری") + `<div class="tabs" role="tablist" style="margin-bottom:14px"><button class="tab" role="tab" aria-selected="${t === "list"}" data-a="vtab" data-v="list">همه</button><button class="tab" role="tab" aria-selected="${t === "new"}" data-a="vtab" data-v="new">ثبت نامه‌ی جدید</button></div>` +
  (t === "new" ? `<div class="card" style="max-width:820px"><p class="mini" style="margin-bottom:10px">نامه‌ی رسیده از معاونت را برای شرکت ثبت کنید. شرکت فرایند را در سامانه می‌بیند و نامه را خودش بارگذاری نمی‌کند.</p><div class="fieldset-grid">
   ${fIn("vco", "شرکت (شناسه‌ی ملی)", `${S.org.legal} · ${S.org.p["شناسه ملی شرکت"]}`)}${fIn("vno", "شماره‌ی نامه", "۱۲۳۴/ص/۱۴۰۵")}${fIn("vdate", "تاریخ نامه", jd(T.addDays(S.today, -3)))}${fIn("vtitle", "عنوان طرح", "توسعه‌ی نرم‌افزار پایش")}${fIn("vamt", "مبلغ (تومان)", "۱٬۵۰۰٬۰۰۰٬۰۰۰")}
   <div class="field"><label for="vtype">نوع تسهیلات طبق نامه</label><select class="input" id="vtype"><option>جعاله</option><option>قرض‌الحسنه</option></select></div>
   <div class="field"><label for="vg">ضامن</label><select class="input" id="vg"><option>با ضامن</option><option>بدون ضامن</option></select></div>
   <div class="field"><label for="vmode">نوع تأمین طبق نامه</label><select class="input" id="vmode"><option>با حد اعتباری صندوق</option><option>با تضامین مشخص (پرونده‌ی کوتاه)</option></select></div></div>
   <div class="row" style="margin:10px 0">تصویر نامه ${attachInput("vfile")}</div><button class="btn btn-primary" data-a="letter-new">ثبت و اطلاع به شرکت</button></div>`
  : S.letters.length ? `<div class="card table-wrap"><table class="table"><thead><tr><th>نامه</th><th>شرکت</th><th>طرح</th><th>مبلغ</th><th>نوع</th><th>درخواست</th><th>مرحله</th></tr></thead><tbody>${S.letters.map((L) => { const r = R(L.reqId); return `<tr class="clickable" data-a="go" data-r="req" data-id="${r.id}"><td>${fa(L.no)}</td><td>${esc(S.org.legal)}</td><td>${esc(L.title)}</td><td>${short(L.amount)}</td><td>${L.type} · ${L.guarantor}</td><td>${r.no}</td><td>${STG[stage(r)].fa}</td></tr>`; }).join("")}</tbody></table></div>` : `<div class="card empty"><strong>نامه‌ای ثبت نشده است</strong><span>از زبانه‌ی «ثبت نامه‌ی جدید» نامه‌ی رسیده از معاونت را ثبت کنید.</span></div>`);
}
function stSupport() {
  const id = S.st.id, k = id ? S.tickets.find((x) => x.id === id) : null;
  const list = `<div class="card table-wrap"><table class="table"><thead><tr><th>شماره</th><th>عنوان</th><th>موضوع</th><th>درخواست</th><th>وضعیت</th></tr></thead><tbody>${S.tickets.map((x) => `<tr class="clickable" data-a="go" data-r="support" data-id="${x.id}"><td class="ltr">${x.no}</td><td>${esc(x.subject)}</td><td>${CATS[x.cat]}</td><td>${x.reqId ? R(x.reqId).no : "—"}</td><td>${chip(...(x.status === "waiting_fund" ? ["منتظر پاسخ صندوق", "warning"] : x.status === "waiting_you" ? ["منتظر شرکت", "info"] : TK_FA.closed))}</td></tr>`).join("") || '<tr><td colspan="5" class="mini">تیکتی نیست.</td></tr>'}</tbody></table></div>`;
  if (k) return head(`تیکت ${k.no} · ${esc(k.subject)}`, `<button class="btn btn-outline btn-sm" data-a="go" data-r="support">همه‌ی تیکت‌ها</button>`) + `<div class="two"><div class="stack"><div class="card"><div class="thread" style="width:100%">${k.msgs.map((m) => msgHtml(m, "fund")).join("")}</div></div>${k.status !== "closed" ? `<div class="card stack-sm"><textarea class="textarea" id="strep" placeholder="پاسخ به شرکت"></textarea><div class="row">${attachInput("stfile")}</div><button class="btn btn-primary btn-sm" data-a="ticket-st" data-id="${k.id}">ارسال پاسخ</button></div>` : ""}</div><div class="card"><dl class="kv"><dt>شرکت</dt><dd>${esc(S.org.legal)}</dd><dt>موضوع</dt><dd>${CATS[k.cat]}</dd><dt>درخواست مرتبط</dt><dd>${k.reqId ? `<button class="linklike" data-a="go" data-r="req" data-id="${k.reqId}">${R(k.reqId).no}</button>` : "—"}</dd><dt>مهلت پاسخ</dt><dd>یک روز کاری</dd></dl></div></div>`;
  return head("تیکت‌ها") + list;
}
function stPage() {
  const { r, id } = S.st;
  const body = r === "dash" ? stDash() : r === "reqs" ? stReqs() : r === "debt" ? stReqs("debt") : r === "cases" ? stReqs("case") : r === "req" ? stReq(id) : r === "con" ? stCon(id) : r === "cons" ? stCons() : r === "fws" ? stFws() : r === "regs" ? stRegs() : r === "tpls" ? stTpls() : r === "tpl" ? stTpl(id) : r === "settings" ? stSettings() : r === "vp" ? stVp() : r === "support" ? stSupport() : stDash();
  return stShell(body, r);
}

/* ------------------------------------------------------------------ frames, guide and events */
const FR = {};
function initFrame(app) {
  const f = document.getElementById(app), d = f.contentDocument;
  d.open(); d.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>${window.APP_CSS[app]}${window.APP_CSS.doc}</style></head><body></body></html>`); d.close();
  d.addEventListener("click", (e) => {
    const el = e.target.closest("[data-a]"); if (!el) return;
    if (el.dataset.a === "sheet-close" && e.target.closest("[data-stop]") && !e.target.closest('button[data-a="sheet-close"]')) return;
    if (el.disabled) return; e.preventDefault(); act(app, el.dataset.a, el);
  });
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches?.('[role="button"]')) e.target.click(); });
  d.addEventListener("change", (e) => onChange(app, e.target));
  // a change fires when a field loses focus, often on the press of a button: draw again only after that click lands
  d.addEventListener("pointerdown", () => (FR[app].down = true), true);
  d.addEventListener("pointerup", () => setTimeout(() => { FR[app].down = false; if (FR[app].dirty) { FR[app].dirty = false; render(); } }, 0), true);
  d.addEventListener("input", (e) => { if (e.target.dataset.f !== undefined) onField(e.target); });
  FR[app] = { f, d, key: "" };
}
function paint(app, html, key) {
  const F = FR[app], se = F.d.scrollingElement || F.d.documentElement; const y = se.scrollTop;
  F.d.body.innerHTML = html;
  const pv = F.d.getElementById("pv"); const py = F.pv || 0;
  se.scrollTop = F.key === key ? y : 0; if (pv && F.key === key) pv.scrollTop = py; F.key = key;
}
function render() {
  if (FR.st) { const pv = FR.st.d.getElementById("pv"); FR.st.pv = pv ? pv.scrollTop : 0; }
  paint("co", coPage(), S.co.r + (S.co.id || ""));
  paint("st", stPage(), S.st.r + (S.st.id || "") + S.role);
  renderGuide();
}
function setView(v) { S.view = v; document.getElementById("phone").hidden = v === "st"; document.getElementById("desk").hidden = v === "co"; document.querySelectorAll("#view button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v))); fitDesk(); }
/* the staff panel is a desktop app: below 1280 px it is drawn at 1280 and scaled down, so it keeps its sidebar layout */
function fitDesk() {
  const box = document.querySelector("#desk .body"), f = document.getElementById("st"); if (!box || box.offsetParent === null) return;
  const W = box.clientWidth, H = box.clientHeight, k = Math.min(1, W / 1280);
  f.style.width = `${W / k}px`; f.style.height = `${H / k}px`; f.style.transform = k < 1 ? `scale(${k})` : ""; f.style.transformOrigin = "top right";
}
window.addEventListener("resize", fitDesk);
function renderGuide() {
  const r = S.sel ? R(S.sel) : S.reqs[0];
  const w = r ? who(r) : null;
  document.getElementById("next").innerHTML = !r ? `<div class="next"><div class="k">شروع</div><div class="t">${S.limit ? "در اپ شرکت یک خدمت را درخواست کنید" : "در اپ شرکت پرونده‌ی اعتباری را تشکیل دهید؛ خدمات پس از تعیین حد باز می‌شوند"}</div><button data-g="${S.limit ? "co-services" : "co-case"}">${S.limit ? "رفتن به خدمات" : "تشکیل پرونده‌ی اعتباری"}</button></div>`
    : w ? `<div class="next"><div class="k">نوبت بعدی · ${r.no}</div><div class="t">${w === "company" ? "شرکت" : ROLES[w].fa}: ${STG[stage(r)].fa}</div><button data-g="turn">${w === "company" ? "رفتن به اپ شرکت" : "رفتن به پنل صندوق"}</button></div>`
    : `<div class="next" style="background:#f0fdf4;border-color:#86efac"><div class="k" style="color:#166534">${r.no}</div><div class="t">این درخواست تمام شد</div><button data-g="co-services" style="background:#16a34a">خدمت دیگری را امتحان کنید</button></div>`;
  document.getElementById("reqpick").innerHTML = S.reqs.length ? S.reqs.map((x) => `<button data-g="sel" data-id="${x.id}" aria-pressed="${x.id === r?.id}">${x.no} · ${SVC[x.service].fa}<br><span style="color:#64748b">${STG[stage(x)].fa}</span></button>`).join("") : '<span style="color:#64748b">هنوز درخواستی نیست.</span>';
  document.getElementById("steps").innerHTML = r ? r.pipe.filter((x) => x !== "done").map((x, i) => `<li class="${i < r.si ? "done" : i === r.si ? "cur" : ""}"><span class="d">${i < r.si ? "✓" : ""}</span><span>${STG[x].fa}<span class="who">${STG[x].who === "company" ? "شرکت · اپ شرکت" : ROLES[STG[x].who].fa + " · پنل صندوق"}</span></span></li>`).join("") : '<li style="color:#64748b">—</li>';
  document.getElementById("log").innerHTML = S.log.slice(0, 40).map((l) => `<li><span class="w">${l.who}</span> ${l.text} <span style="color:#94a3b8">${l.at}</span></li>`).join("") || '<li style="color:#64748b">رویدادی نیست.</li>';
  document.getElementById("coTurn").innerHTML = w === "company" ? '<span class="turn">نوبت شرکت</span>' : "";
  document.getElementById("stTurn").innerHTML = w && w !== "company" ? `<span class="turn">نوبت ${ROLES[w].fa}</span>` : "";
  document.getElementById("role").value = S.role;
  document.getElementById("kb").checked = S.org.kb;
}
function goTurn(r) {
  const w = who(r); if (!w) return;
  if (w === "company") { const s = stage(r); if (s === "sign") { S.co.r = "con"; S.co.id = r.cons.find((x) => C(x).status === "published") || r.cons[0]; } else { S.co.r = "req"; S.co.id = r.id; } if (S.view === "st") setView("co"); }
  else { S.role = w; S.st.r = "req"; S.st.id = r.id; if (S.view === "co") setView("st"); }
}
function after(r) { S.sel = r.id; if (S.follow) goTurn(r); render(); }
function toast(m) { const t = document.getElementById("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2800); }
const $ = (app, id) => FR[app].d.getElementById(id);
const val = (app, id) => $(app, id)?.value ?? "";

function act(app, a, el) {
  const id = el.dataset.id;
  if (a === "go") {
    if (el.dataset.r === "none") return toast("این بخش در این دمو نیست؛ در اپ واقعی همان صفحه‌ی امروز است.");
    if (app === "co") { S.co.r = el.dataset.r; S.co.id = id || null; if (el.dataset.r === "svc" && id === "guarantee") S.co.gmode = S.co.gmode || "single"; }
    else { S.st.r = el.dataset.r; S.st.id = id || null; if (el.dataset.r === "debt") S.st.filter = "debt"; if (el.dataset.r === "reqs") S.st.filter = null; }
    if (id && R(id)) S.sel = id; return render();
  }
  if (a === "set") { S.co[el.dataset.k] = el.dataset.v; return render(); }
  if (a === "role") { S.role = el.dataset.v; return render(); }
  if (a === "tab") { S.st.tab = el.dataset.v; return render(); }
  /* company */
  if (a === "svc-submit") {
    const amt = tomanIn(val("co", "amt"));
    if (!amt) return toast("مبلغ را وارد کنید.");
    const data = { amount: amt, title: val("co", "title"), months: num(val("co", "months")), pref: val("co", "pref"), purpose: val("co", "purpose"), letter: val("co", "letter"), count: num(val("co", "cnt")) };
    if (id === "guarantee") { const due = jIn(val("co", "due")); if (!due) return toast("سررسید را به شکل ۱۴۰۶/۰۳/۳۱ وارد کنید."); Object.assign(data, { gmode: S.co.gmode, gtype: val("co", "gtype"), beneficiary: val("co", "ben"), due, title: "" }); if (S.co.gmode === "multi" && fwOf("guarantee") && amt > fwOf("guarantee").ceiling - fwOf("guarantee").used) return toast("مبلغ از مانده‌ی سقف ضمانت‌نامه‌ها بیشتر است."); }
    if (amt > limitLeft()) return toast(`مبلغ از مانده‌ی حد اعتباری (${short(limitLeft())}) بیشتر است.`);
    const r = newRequest(id, data); S.co.r = "req"; S.co.id = r.id; return after(r);
  }
  if (a === "chq-add") { const r = R(S.co.id); r.cheques.push({ id: "q" + ++S.seq, issuer: "", bank: "", sayad: "", due: null, amount: 0n, img: null, imgName: "", status: "new", reason: "" }); return render(); }
  if (a === "chq-del") { const r = R(S.co.id); r.cheques = r.cheques.filter((c) => c.id !== id); return render(); }
  if (a === "chq-submit") {
    const r = R(id), d = r.decision, t = chequeTotals(r), room = S.limit && limitLeft() < d.ceiling ? limitLeft() : d.ceiling;
    const pend = r.cheques.filter((c) => c.status === "new" || c.status === "fix");
    if (pend.some((c) => !c.issuer || !c.bank || !c.due || !c.amount)) return toast("صادرکننده، بانک، سررسید و مبلغ همه‌ی چک‌ها را کامل کنید.");
    if (pend.some((c) => daysTo(c.due) <= 0)) return toast("سررسید چک باید بعد از امروز باشد.");
    if (t.face > room) return toast("جمع ارزش اسمی از سقف بیشتر است.");
    doSubmitCheques(r); return after(r);
  }
  if (a === "deposit") { const r = R(id); doDeposit(r); return after(r); }
  if (a === "doc") { S.co.sheet = { kind: "doc", id }; return render(); }
  if (a === "print") return printDoc(C(id));
  if (a === "sign-open") { if (!$("co", "agree")?.checked) return toast("اول تأیید کنید که متن را خوانده‌اید."); S.co.sheet = { kind: "otp", id }; return render(); }
  if (a === "sign-ok") { if (en(val("co", "otp")).trim() !== "482915") { S.co.sheet.err = "کد درست نیست."; return render(); } S.co.sheet = null; const c = C(id); doSign(c); return after(R(c.reqId)); }
  if (a === "sheet-close") { S.co.sheet = null; return render(); }
  if (a === "note") { const n = S.notes.find((x) => x.id === Number(id)); n.read = true; if (n.link) { S.co.r = n.link[0]; S.co.id = n.link[1]; if (n.link[0] === "req") S.sel = n.link[1]; } return render(); }
  if (a === "read-all") { S.notes.forEach((n) => (n.read = true)); return render(); }
  if (a === "msg") { const t = val("co", "msg").trim(); if (!t) return; message(R(id), "co", t); return render(); }
  if (a === "case-submit") { const amount = tomanIn(val("co", "camt")); if (!amount) return toast("مبلغ را وارد کنید."); const r = newRequest("case", { amount, files: [...pickFiles("co", "cf1"), ...pickFiles("co", "cf2"), ...pickFiles("co", "cf3")] }); S.co.r = "req"; S.co.id = r.id; return after(r); }
  if (a === "pick") { const r = R(id); const v = FR.co.d.querySelector('input[name="slot"]:checked'); doPick(r, Number(v?.value ?? 0)); return after(r); }
  if (a === "ticket-new") {
    const subject = val("co", "tsub").trim(), text = val("co", "tmsg").trim(); if (subject.length < 3 || !text) return toast("عنوان و پیام را بنویسید.");
    const k = newTicket({ cat: val("co", "tcat"), reqId: val("co", "treq") || null, subject, text, files: pickFiles("co", "tfile") }); S.co.ttab = "list"; S.co.r = "ticket"; S.co.id = k.id; return render();
  }
  if (a === "ticket-reply") { const k = S.tickets.find((x) => x.id === id); const t = val("co", "trep").trim(), files = pickFiles("co", "trfile"); if (!t && !files.length) return; ticketReply(k, "co", t, files); return render(); }
  if (a === "ticket-close") { const k = S.tickets.find((x) => x.id === id); k.status = "closed"; logE("شرکت", `تیکت ${k.no} را بست`); return render(); }
  if (a === "file") return saveFile(FILES[el.dataset.f]);
  /* staff */
  const r = id ? R(id) : null;
  if (a === "scoring") { const ceiling = tomanIn(val("st", "ceil")), until = jIn(val("st", "until")); if (!ceiling || !until) return toast("سقف و تاریخ را کامل کنید."); doScoring(r, { ceiling, months: num(val("st", "mon")) || 6, until, note: val("st", "note") }); return after(r); }
  if (a === "review") { doReview(r, { amount: tomanIn(val("st", "amt")) || r.data.amount, note: val("st", "note") }); return after(r); }
  if (a === "committee") {
    const d = cfDraft(r); const tpls = cfTemplates(r, d);
    const dec = { tpl: r.service === "debt" ? "debt" : d.tpl, amount: d.amount, f: Object.fromEntries(tpls.map((t) => [t, d.f[t]])), coll: Object.entries(d.coll).filter(([, v]) => v.on).map(([type, v]) => ({ type, amount: v.amount })), trusted: d.trusted, depAlt: d.depAlt };
    if (r.service === "debt") Object.assign(dec, { ceiling: d.ceiling, months: Number(d.months), until: d.until });
    if (d.trusted && !S.fw.some((f) => f.kind === "services") && r.service !== "guarantee") dec.fw = { kind: "services", ceiling: d.fwCeiling, until: d.fwUntil };
    if (r.service === "guarantee" && r.data.gmode === "multi") dec.fw = { kind: "guarantee", ceiling: d.gCeiling, until: d.gUntil };
    if (!["debt", "guarantee"].includes(r.service)) { const f = dec.f[dec.tpl]; const stages = num(f["تعداد مراحل پرداخت"] ?? 0); dec.first = f["مبلغ پرداخت مرحله اول"] || (stages ? d.amount / BigInt(stages) : d.amount); }
    doCommittee(r, dec); return after(r);
  }
  if (a === "rate") { const rt = num(val("st", "rate")); if (!rt) return toast("نرخ را وارد کنید."); doRate(r, rt); return after(r); }
  if (a === "chk") {
    for (const c of r.cheques.filter((x) => x.status === "sent")) { const v = FR.st.d.querySelector(`[data-v="${c.id}|verdict"]`).value; const why = FR.st.d.querySelector(`[data-v="${c.id}|reason"]`).value.trim(); if (v === "fix" && !why) return toast("برای چک برگشتی دلیل بنویسید؛ شرکت آن را در اعلان می‌بیند."); c.status = v; c.reason = why; }
    if (!r.cheques.some((c) => c.status === "ok" || c.status === "fix")) return toast("دست‌کم یک چک باید تأیید یا برای اصلاح برگردد.");
    doReviewCheques(r); return after(r);
  }
  if (a === "save") { const c = C(id); saveVersion(c); toast(`نسخه‌ی ${fa(c.versions.length)} در پرونده ذخیره شد.`); return render(); }
  if (a === "print-st") return printDoc(C(id), Number(el.dataset.ver) || (C(id).versions.length || undefined));
  if (a === "word") return downloadWord(C(id), Number(el.dataset.ver) || (C(id).versions.length || undefined));
  if (a === "send-approval") { doSendForApproval(r); return after(r); }
  if (a === "approve") { doApprove(r); return after(r); }
  if (a === "approve-back") { const n = val("st", "back").trim(); if (!n) return toast("یادداشت برگشت را بنویسید."); r.backNote = n; doReturnDraft(r, n); return after(r); }
  if (a === "physical") { if ([...FR.st.d.querySelectorAll(".phy")].some((x) => !x.checked)) return toast("همه‌ی موارد باید تحویل شده باشد."); doPhysical(r); return after(r); }
  if (a === "check") { doCheck(r); return after(r); }
  if (a === "issue") { doIssue(r, val("st", "gno")); return after(r); }
  if (a === "case-review") { const limit = tomanIn(val("st", "climit")), until = jIn(val("st", "cuntil")); if (!limit || !until) return toast("حد و تاریخ را کامل کنید."); doCaseReview(r, { limit, until }); return after(r); }
  if (a === "case-decide") { const limit = tomanIn(val("st", "dlimit")); if (!limit) return toast("حد مصوب را وارد کنید."); doCaseDecide(r, limit); return after(r); }
  if (a === "slots") {
    const slots = []; for (let i = 0; i < 4; i++) { const d = val("st", "sd" + i).trim(); if (!d) continue; const iso = jIn(d), from = val("st", "sf" + i).trim(), to = val("st", "st" + i).trim(); if (!iso || !from || !to) return toast(`ردیف ${fa(i + 1)} را کامل کنید.`); if (daysTo(iso) <= 0) return toast("تاریخ باید بعد از امروز باشد."); slots.push({ date: iso, from: fa(en(from)), to: fa(en(to)) }); }
    if (slots.length < 2) return toast("دست‌کم دو زمان پیشنهاد کنید تا شرکت بتواند انتخاب کند.");
    doSlots(r, slots); return after(r);
  }
  if (a === "activate") { doActivate(r); return after(r); }
  if (a === "payorder") { doPayOrder(r, val("st", "pm")); return after(r); }
  if (a === "payok") { doPayOk(r); return after(r); }
  if (a === "payback") { const n = val("st", "pback").trim(); if (!n) return toast("یادداشت برگشت را بنویسید."); doPayBack(r, n); return after(r); }
  if (a === "payexec") { const t = val("st", "ptrack").trim(); if (!t) return toast("شماره‌ی پیگیری را وارد کنید."); doPayExec(r, t); return after(r); }
  if (a === "vtab") { S.st.vtab = el.dataset.v; return render(); }
  if (a === "letter-new") {
    const amount = tomanIn(val("st", "vamt")), date = jIn(val("st", "vdate")); if (!amount || !date || !val("st", "vno").trim()) return toast("شماره، تاریخ و مبلغ نامه را کامل کنید.");
    const r2 = registerLetter({ no: val("st", "vno").trim(), date, title: val("st", "vtitle").trim(), amount, type: val("st", "vtype"), guarantor: val("st", "vg"), mode: val("st", "vmode"), files: pickFiles("st", "vfile") });
    S.st.vtab = "list"; return after(r2);
  }
  if (a === "ticket-st") { const k = S.tickets.find((x) => x.id === id); const t = val("st", "strep").trim(), files = pickFiles("st", "stfile"); if (!t && !files.length) return; ticketReply(k, "fund", t, files); return render(); }
  if (a === "smsg") { const t = val("st", "smsg").trim(); if (!t) return; message(r, "fund", t); return render(); }
}
let pending = null;
function later(app) { if (FR[app].down) FR[app].dirty = true; else if (!pending) pending = setTimeout(() => { pending = null; render(); }, 0); }
function onChange(app, el) {
  const ds = el.dataset; const render = () => later(app);
  if (ds.pick) { const n = $(app, ds.pick + "-n"); if (n) n.textContent = [...el.files].map((f) => f.name).join("، "); return; }
  if (ds.chq) { const [qid, k] = ds.chq.split("|"); const c = R(S.co.id).cheques.find((x) => x.id === qid); if (k === "amount") c.amount = tomanIn(el.value) ?? 0n; else if (k === "due") c.due = jIn(el.value); else if (k === "sayad") c.sayad = en(el.value).replace(/\D/g, ""); else c[k] = el.value; return render(); }
  if (ds.chqf) { const f = el.files[0]; if (!f) return; const c = R(S.co.id).cheques.find((x) => x.id === ds.chqf); c.img = URL.createObjectURL(f); c.imgName = f.name; return render(); }
  if (ds.cf) { const d = cfDraft(R(S.st.id)); const k = ds.cf; d[k] = el.type === "checkbox" ? el.checked : ds.type === "money" ? tomanIn(el.value) ?? 0n : ds.type === "date" ? jIn(el.value) || d[k] : el.value; if (k === "amount" || k === "tpl") { const r = R(S.st.id); for (const t of cfTemplates(r, d)) if (t !== "fs") d.f[t] = defaultsFor({ ...r, data: { ...r.data, amount: d.amount } }, t); } return render(); }
  if (ds.cff) { const d = cfDraft(R(S.st.id)); const [t, l] = ds.cff.split("|"); d.f[t][l] = isMoney(l) ? tomanIn(el.value) ?? 0n : el.value; return render(); }
  if (ds.coll) { const d = cfDraft(R(S.st.id)); const [k, f] = ds.coll.split("|"); d.coll[k] = d.coll[k] || {}; d.coll[k][f] = el.type === "checkbox" ? el.checked : /طلا|نفر/.test(k) ? el.value : tomanIn(el.value) ?? 0n; return render(); }
  if (ds.set !== undefined) { S.settings.fund[ds.set] = el.value; return; }
}
function onField(el) {
  const c = C(S.st.id); c.values[el.dataset.f] = el.value;
  el.classList.toggle("miss", !el.value.trim());
  const pv = $("st", "pv"); if (pv) { const y = pv.scrollTop; pv.innerHTML = renderDoc(c); pv.scrollTop = y; }
  const m = missingOf(c).length; const mi = $("st", "miss"); if (mi) mi.textContent = m ? `${fa(m)} فیلد خالی` : "همه پر است";
}

/* ------------------------------------------------------------------ attachments: picked files stay in memory; opening one saves it */
const FILES = {};
function pickFiles(app, id) {
  const inp = $(app, id); if (!inp?.files?.length) return [];
  return [...inp.files].map((f) => { const key = "x" + ++S.seq; FILES[key] = f; return { key, name: f.name, type: f.type, url: URL.createObjectURL(f) }; });
}
function fakeFile(name, text) { const f = new File([text], name, { type: "text/plain" }); const key = "x" + ++S.seq; FILES[key] = f; return { key, name, type: f.type, url: URL.createObjectURL(f) }; }
async function saveFile(f) {
  if (!f) return;
  try { const dl = window.claude?.use ? await window.claude.use("downloads") : null; if (dl) { await dl.save({ filename: f.name, data: f }); return toast("فایل ذخیره شد."); } } catch { return toast("ذخیره‌ی فایل انجام نشد."); }
  const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
}

/* ------------------------------------------------------------------ presets */
function fillParties(c) {
  for (const f of fieldsOf(c)) if (f.missing && EDITABLE.has(f.src)) c.values[f.label] = /کد ملی|شماره شناسنامه|کدپستی|شماره تماس|شماره ثبت|شناسه ملی|کد اقتصادی|پلاک/.test(f.label) ? fa("1234567") : /نشانی/.test(f.label) ? "تهران، نشانی نمونه" : /نام پدر/.test(f.label) ? "حسین" : /نام/.test(f.label) ? "ضامن نمونه" : /تعداد صفحات پیوست/.test(f.label) ? "۲" : "نمونه";
}
function busy() {
  const v = S.view; S = fresh(); S.view = v; S.org.kb = document.getElementById("kb").checked;
  const asRole = (r, fn) => { const o = S.role; S.role = r; fn(); S.role = o; };
  // 0) the company's credit case: limit set
  const cs = newRequest("case", { amount: 100_000_000_000n }); doCaseReview(cs, { limit: 100_000_000_000n, until: "2027-12-21" }); doCaseDecide(cs, 100_000_000_000n);
  // 1) guarantee, single, issued last week
  const g = newRequest("guarantee", { gmode: "single", gtype: "حسن انجام کار", amount: 8_000_000_000n, beneficiary: "شرکت آب و فاضلاب نمونه", due: "2027-06-20", title: "" });
  doReview(g, {}); doCommittee(g, { tpl: "gs", f: { gs: defaultsFor(g, "gs") }, coll: [{ type: "سفته", amount: 8_800_000_000n }] });
  asRole("expert", () => { fillParties(C(g.cons[0])); saveVersion(C(g.cons[0])); }); doSendForApproval(g); doApprove(g); doSign(C(g.cons[0])); doDeposit(g); doIssue(g, "ض/۱۴۰۵/۱۰۱");
  // 2) internal jo'ale with a framework: waiting for the company's signature
  const i = newRequest("internal", { amount: 30_000_000_000n, title: "خط تولید سنسور", months: 24, pref: "جعاله" });
  doReview(i, {}); const fi = defaultsFor(i, "ij");
  doCommittee(i, { tpl: "ij", amount: 30_000_000_000n, f: { ij: fi, fs: {} }, coll: [{ type: "چک ضمانت با ظهرنویسی ضامنین", amount: 39_000_000_000n }, { type: "ضامن (نفر)", amount: "۲" }, { type: "طلا (گرم)", amount: "۵۰" }], trusted: true, fw: { kind: "services", ceiling: 60_000_000_000n, until: "2027-12-21" }, first: fi["مبلغ پرداخت مرحله اول"] });
  asRole("expert", () => i.cons.map(C).forEach((c) => { fillParties(c); saveVersion(c); })); doSendForApproval(i); doApprove(i);
  // 3) debt purchase: one cheque returned for a fix
  const d = newRequest("debt", { amount: 16_000_000_000n, title: "مشتریان پروژه‌ی سنسور", count: 4 });
  doScoring(d, { ceiling: 20_000_000_000n, months: 6, until: "2027-02-19" });
  doCommittee(d, { tpl: "debt", f: { debt: defaultsFor(d, "debt") }, ceiling: 20_000_000_000n, months: 6, until: "2027-02-19", coll: [] }); doRate(d, 3);
  const q = (issuer, bank, sayad, due, amount, img, st, reason = "") => ({ id: "q" + ++S.seq, issuer, bank, sayad, due, amount, img, imgName: img ? "cheque.jpg" : "", status: st, reason });
  d.cheques = [q("پارس الکترونیک", "ملت", "1234567890123456", T.addDays(S.today, 45), 4_500_000_000n, null, "new"), q("صنایع نوین کیان", "صادرات", "2234567890123456", T.addDays(S.today, 75), 3_000_000_000n, null, "new"), q("آرین تجهیز", "تجارت", "3234567890123456", T.addDays(S.today, 120), 6_000_000_000n, null, "new"), q("پارس الکترونیک", "ملت", "4234567890123456", T.addDays(S.today, 160), 2_500_000_000n, null, "new")];
  doSubmitCheques(d); d.cheques.forEach((c, k) => { c.status = k === 2 ? "fix" : "ok"; if (k === 2) c.reason = "تصویر پشت چک خوانا نیست و شماره‌ی صیادی با تصویر نمی‌خواند."; });
  doReviewCheques(d);
  asRole("expert", () => registerLetter({ no: "۲۲۱۰/ص/۱۴۰۵", date: T.addDays(S.today, -4), title: "توسعه‌ی نرم‌افزار پایش", amount: 15_000_000_000n, type: "جعاله", guarantor: "با ضامن", mode: "با حد اعتباری صندوق" }));
  const k = newTicket({ cat: "contracts", reqId: i.id, subject: "پرسش درباره‌ی مدارک ضامن", text: "آیا گواهی کسر از حقوق ضامن دوم کافی است؟" });
  asRole("expert", () => ticketReply(k, "fund", "بله کافی است. فهرست کامل مدارک ضامنین پیوست است.", [fakeFile("فهرست مدارک ضامنین.txt", "۱. کارت ملی\n۲. گواهی کسر از حقوق\n۳. فیش حقوقی سه ماه اخیر")]));
  S.notes.forEach((n, k) => { if (k > 3) n.read = true; });
  S.sel = d.id; S.co = { r: "home", id: null, ntab: "all", rtab: "req", sheet: null, gmode: "single" }; S.st = { r: "dash", id: null, tab: "chq" }; S.role = "expert";
  S.log.unshift({ who: "دمو", text: "داده‌ی نمونه: یک ضمانت‌نامه‌ی صادرشده، یک جعاله‌ی منتظر امضا با قرارداد دفعات، یک خرید دین با چک برگشتی، یک معرفی‌نامه‌ی معاونت و یک تیکت پاسخ‌داده.", at: "" });
  render();
}
function start() {
  const v = S?.view; S = fresh(); if (v) S.view = v;
  notify({ kind: "info", title: "به سامانه‌ی صندوق خوش آمدید", body: "هر خبر تازه درباره‌ی درخواست‌ها، قراردادها و پیام کارشناسان اینجا می‌آید." });
  render();
}

/* ------------------------------------------------------------------ boot */
document.getElementById("role").innerHTML = Object.entries(ROLES).map(([k, v]) => `<option value="${k}">${v.fa}</option>`).join("");
document.getElementById("view").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { setView(b.dataset.v); render(); } });
document.getElementById("role").addEventListener("change", (e) => { S.role = e.target.value; if (S.view === "co") setView("st"); render(); });
document.getElementById("follow").addEventListener("change", (e) => { S.follow = e.target.checked; });
document.getElementById("kb").addEventListener("change", (e) => { S.org.kb = e.target.checked; logE("دمو", e.target.checked ? "شرکت دانش‌بنیان شد" : "شرکت دانش‌بنیان نیست"); render(); });
document.getElementById("preset-busy").addEventListener("click", busy);
document.getElementById("docview").addEventListener("click", (e) => {
  const b = e.target.closest("[data-d]"); if (!b) return; const box = document.getElementById("docview"), c = C(box.dataset.id), ver = Number(box.dataset.ver) || undefined;
  if (b.dataset.d === "close") box.hidden = true;
  if (b.dataset.d === "word") downloadWord(c, ver);
  if (b.dataset.d === "print") { try { const w = document.getElementById("printer").contentWindow; w.focus(); w.print(); } catch { toast("چاپ در این نمایش بسته است؛ فایل Word را بگیرید و چاپ کنید."); } }
});
document.getElementById("preset-fresh").addEventListener("click", () => { start(); setView(S.view); });
document.querySelector(".guide").addEventListener("click", (e) => {
  const b = e.target.closest("[data-g]"); if (!b) return; const g = b.dataset.g;
  if (g === "co-services") { S.co.r = "services"; S.co.id = null; if (S.view === "st") setView("co"); }
  if (g === "co-case") { S.co.r = "case"; S.co.id = null; if (S.view === "st") setView("co"); }
  if (g === "turn") { const r = S.sel ? R(S.sel) : S.reqs[0]; if (r) goTurn(r); }
  if (g === "sel") { S.sel = b.dataset.id; const r = R(S.sel); S.co.r = "req"; S.co.id = r.id; S.st.r = "req"; S.st.id = r.id; }
  render();
});
initFrame("co"); initFrame("st");
S = fresh(); setView(window.innerWidth >= 1900 ? "both" : "co");
start();
