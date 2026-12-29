/**
 * Contracts after the committee (doc 10): the fund's templates, where each field's value comes from, the values that
 * are calculated (amounts in words, the instalment table, the cheque table), the debt-purchase price, the guarantee's
 * deposit and fee, the signing time slots, and the state machines of contracts, multiple-use contracts («قرارداد
 * دفعات»), payouts and guarantees.
 *
 * A template is a Word file whose blanks are «fields». The field names are shared across templates, so one name always
 * means the same thing; the source of a value is decided by its name (classifyField). Money is bigint rials; dates are
 * ISO; Jalali only for display, in the contract text.
 */
import type { Machine } from "./stateMachines.js";
import { addDays, isoToJalali, jalaliToIso, isoToUtcDate, type IsoDate } from "./jalali.js";
import { formatMoney, toPersianDigits } from "./money.js";
import type { FacilityRoute, ServiceKind } from "./services.js";

// ------------------------------------------------------------------ templates

export const TEMPLATE_IDS = ["fs", "gm", "gs", "debt", "ij", "ip", "ii", "iq", "cj", "cq", "vj", "vjn", "vq", "vqn"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export type Aqd = "jo'ale" | "civil_partnership" | "instalment_sale" | "qard" | "debt_purchase" | "guarantee" | "framework";
export const AQD_FA: Record<Aqd, string> = {
  "jo'ale": "جعاله", civil_partnership: "مشارکت مدنی", instalment_sale: "فروش اقساطی", qard: "قرض‌الحسنه",
  debt_purchase: "خرید دین", guarantee: "ضمانت‌نامه", framework: "قرارداد دفعات",
};
export interface TemplateMeta { id: TemplateId; title: string; aqd: Aqd; file: string; status: "active" | "draft"; framework?: "services" | "guarantee" }
/** The files are the anonymized templates (contract-templates/README.md in the project); `draft` needs legal review. */
export const TEMPLATES: Record<TemplateId, TemplateMeta> = {
  fs: { id: "fs", title: "خدمات مالی به دفعات", aqd: "framework", file: "fs.docx", status: "active", framework: "services" },
  gm: { id: "gm", title: "ضمانت‌نامه به دفعات", aqd: "framework", file: "gm.docx", status: "active", framework: "guarantee" },
  gs: { id: "gs", title: "ضمانت‌نامه‌ی تکی", aqd: "guarantee", file: "gs.docx", status: "active" },
  debt: { id: "debt", title: "خرید دین", aqd: "debt_purchase", file: "debt.docx", status: "active" },
  ij: { id: "ij", title: "جعاله‌ی داخلی", aqd: "jo'ale", file: "ij.docx", status: "active" },
  ip: { id: "ip", title: "مشارکت مدنی داخلی", aqd: "civil_partnership", file: "ip.docx", status: "active" },
  ii: { id: "ii", title: "فروش اقساطی داخلی", aqd: "instalment_sale", file: "ii.docx", status: "active" },
  iq: { id: "iq", title: "قرض‌الحسنه‌ی داخلی", aqd: "qard", file: "iq.docx", status: "draft" },
  cj: { id: "cj", title: "جعاله‌ی خط اعتباری صندوق نوآوری", aqd: "jo'ale", file: "cj.docx", status: "active" },
  cq: { id: "cq", title: "قرض‌الحسنه‌ی نمونه‌سازی خط اعتباری", aqd: "qard", file: "cq.docx", status: "active" },
  vj: { id: "vj", title: "جعاله‌ی معاونت (با ضامن)", aqd: "jo'ale", file: "vj.docx", status: "active" },
  vjn: { id: "vjn", title: "جعاله‌ی معاونت (بدون ضامن)", aqd: "jo'ale", file: "vjn.docx", status: "active" },
  vq: { id: "vq", title: "قرض‌الحسنه‌ی معاونت (با ضامن)", aqd: "qard", file: "vq.docx", status: "active" },
  vqn: { id: "vqn", title: "قرض‌الحسنه‌ی معاونت (بدون ضامن)", aqd: "qard", file: "vqn.docx", status: "active" },
};
/** The committee chooses one of these for an internal facility (doc 10 C1, C5). */
export const INTERNAL_TEMPLATES: TemplateId[] = ["ij", "ip", "ii", "iq"];
export const isTemplateId = (x: unknown): x is TemplateId => (TEMPLATE_IDS as readonly unknown[]).includes(x);

/**
 * The contract a request gets by default (doc 10 C1): every credit-line contract is a jo'ale, prototyping is qard
 * al-hasan; a VP letter's type and guarantor decide; an internal facility defaults to jo'ale (the committee chooses);
 * crowdfunding uses the internal jo'ale until its own template is supplied.
 */
export function defaultTemplate(input: { service: ServiceKind | "crowdfunding"; vp?: { contract_type: "jo'ale" | "qard"; with_guarantor: boolean } | null; multiple?: boolean }): TemplateId {
  if (input.vp) return input.vp.contract_type === "qard" ? (input.vp.with_guarantor ? "vq" : "vqn") : (input.vp.with_guarantor ? "vj" : "vjn");
  switch (input.service) {
    case "debt": return "debt";
    case "guarantee": return input.multiple ? "gm" : "gs";
    case "internal": case "crowdfunding": return "ij";
    case "prototype": return "cq";
    default: return "cj";
  }
}
/** Templates the committee may pick for a request. */
export function allowedTemplates(service: ServiceKind | "crowdfunding", vp: boolean, route?: FacilityRoute): TemplateId[] {
  if (vp) return ["vj", "vjn", "vq", "vqn"];
  if (service === "internal") return INTERNAL_TEMPLATES;
  if (service === "debt") return ["debt"];
  if (service === "guarantee") return ["gs", "gm"];
  if (service === "crowdfunding") return ["ij"];
  return [route === "prototype" || service === "prototype" ? "cq" : "cj"];
}

// ------------------------------------------------------------------ fields and their sources

/** Where a field's value comes from (doc 10 C7). Locked: system, fund, company, request, committee, calc, rows. */
export type FieldSource = "system" | "fund" | "company" | "request" | "committee" | "calc" | "rows" | "party" | "manual";
export const SOURCE_FA: Record<FieldSource, string> = {
  system: "سامانه", fund: "صندوق و داور · از تنظیمات", company: "شرکت · از احراز هویت", request: "از درخواست",
  committee: "مصوبه‌ی کمیته · قفل", calc: "محاسبه‌شده", rows: "جدول‌ها (چک‌ها، اقساط)", party: "ضامنین و وثایق", manual: "سایر",
};
/** The staff may change a value from these sources (the fund's and the company's defaults can be corrected). */
export const EDITABLE_SOURCES: FieldSource[] = ["fund", "company", "party", "manual"];

/** Fields the fund's settings carry (doc 10 §2 `contract_settings`). */
export const FUND_FIELDS = [
  "نام صندوق", "شماره ثبت صندوق", "شناسه ملی صندوق", "کد اقتصادی صندوق", "نشانی صندوق", "کدپستی صندوق", "شماره تماس صندوق",
  "نام مدیرعامل صندوق", "نام پدر مدیرعامل صندوق", "شماره شناسنامه مدیرعامل صندوق", "کد ملی مدیرعامل صندوق",
  "نام عضو هیئت مدیره صندوق", "نام پدر عضو هیئت مدیره صندوق", "شماره شناسنامه عضو هیئت مدیره صندوق", "کد ملی عضو هیئت مدیره صندوق",
  "نام داور", "نام پدر داور", "کد ملی داور", "شماره قرارداد خط اعتباری", "تاریخ قرارداد خط اعتباری",
] as const;
const SYSTEM = new Set(["تاریخ قرارداد", "شماره قرارداد", "تاریخ امضا"]);
/** Fields repeated on each row of a table (cheques, instalments). */
export const ROW_FIELDS = new Set(["صادرکننده چک", "شماره چک", "بانک", "تاریخ سررسید", "مبلغ چک (ریال)", "تاریخ چک", "روز", "ماه", "سال"]);
const REQUEST_FIELDS = new Set(["عنوان طرح", "نوع ضمانت‌نامه", "مبلغ ضمانت‌نامه (عدد)", "تاریخ سررسید ضمانت‌نامه", "تاریخ نامه درخواست", "شماره نامه درخواست", "نام مضمون‌له", "شناسه ملی مضمون‌له", "موضوع قرارداد پایه", "شماره نامه معاونت", "تاریخ نامه معاونت"]);
const CALC = new Set(["مدت کل (ماه)", "تاریخ شروع", "تاریخ پایان", "ارزش اسمی دیون (عدد)", "ثمن معامله (عدد)", "مبلغ قسط (عدد)", "تاریخ اولین قسط", "تاریخ اولین پرداخت", "مبلغ قرض‌الحسنه (عدد)", "کارمزد ضمانت‌نامه (عدد)", "مبلغ باقی‌مانده (عدد)"]);
const DEAL = /مبلغ|مدت|تعداد|نرخ|درصد|دوره|فاصله|سقف|ارزش|ثمن|سهم|آورده|سود|مرحله|کارمزد|موضوع مشارکت/;
const PARTY = /ضامن|وثیقه|پلاک|بخش ثبتی|شهرستان ملک|نشانی ملک|مفروز/;
/** «…» in a template that are names of laws or articles, not fields. */
export const NOT_A_FIELD = /قانون|آیین|آئین|بانکداری|سفته‌ها|ماده|خیار/;
/** Terms the templates themselves put in «» (the parties' names in the contract), which are not blanks. */
export const DEFINED_TERMS = new Set(["عامل", "سرمایه پذیر", "قرارداد صدور ضمانت‌نامه"]);
/** Whether a «…» of a template is a blank to fill (laws, articles and defined terms are quotations). */
export const isFieldLabel = (label: string) => !NOT_A_FIELD.test(label) && !DEFINED_TERMS.has(label);

export function classifyField(label: string): FieldSource {
  if (SYSTEM.has(label)) return "system";
  if (label === "تعداد صفحات") return "manual"; // the expert reads it from the Word version; the system cannot count pages
  if (/روزنامه رسمی/.test(label)) return "company"; // the company's latest gazette notice
  if ((FUND_FIELDS as readonly string[]).includes(label) || /صندوق$|داور|خط اعتباری/.test(label)) return "fund";
  if (ROW_FIELDS.has(label)) return "rows";
  if (REQUEST_FIELDS.has(label)) return "request";
  if (/\(حروف\)/.test(label) || CALC.has(label)) return "calc";
  if (PARTY.test(label)) return "party";
  if (/شرکت/.test(label)) return "company";
  if (DEAL.test(label)) return "committee";
  return "manual";
}
/** A money field (entered in toman on screen, written in rials in the contract). */
export const isMoneyField = (l: string) => /مبلغ|ارزش|ثمن|آورده|سقف|سود پیش|سهم صندوق از سود|کارمزد ضمانت/.test(l) && !/درصد|حروف|تعداد|نرخ/.test(l);
/**
 * What the committee must give for a template, in template order. A template with an instalment table (or a first
 * instalment date) also needs the count, the grace and the interval, even when its text has no blank for them.
 */
export function committeeFields(labels: readonly string[]): string[] {
  const own = labels.filter((l) => classifyField(l) === "committee");
  if (!labels.includes("روز") && !labels.includes("تاریخ اولین قسط")) return own;
  const extra = [...(own.includes("تعداد") || own.includes("تعداد اقساط") ? [] : ["تعداد اقساط"]), "دوره تنفس (ماه)", "فاصله اقساط (ماه)"];
  // a loan whose fee is paid in the instalments: the committee gives the fee itself (doc 10 C15)
  if (labels.includes("روز") && labels.includes("نرخ کارمزد")) extra.push("مبلغ کارمزد (عدد)");
  return [...own, ...extra.filter((x) => !own.includes(x))];
}

// ------------------------------------------------------------------ an instalment plan of the committee's own (doc 10 C18)

/** One instalment: so many months after the first payment, or on a fixed date. A plan uses one of the two throughout. */
export interface PlanRow { month?: number; due?: IsoDate; amount: string }
/** Only a contract that prints a table of instalments can hold different amounts; the others say the instalments are equal. */
export const planAllowed = (labels: readonly string[]) => labels.includes("روز") && labels.includes("مبلغ قسط (عدد)");
/** The loan contracts say each instalment follows the last after the same number of months. */
export const planRegular = (labels: readonly string[]) => labels.includes("فاصله اقساط (ماه)");
/** The profit (or fee) in equal parts every `every` months, `count` times, and the principal with the last one. */
export function profitFirst(principal: bigint, profit: bigint, every: number, count: number): PlanRow[] {
  const each = count > 0 ? profit / BigInt(count) : 0n;
  return Array.from({ length: Math.max(0, count) }, (_, i) => ({ month: (i + 1) * every, amount: (i === count - 1 ? profit - each * BigInt(count - 1) + principal : each).toString() }));
}
/** The same number of months between every two instalments, or null. A single instalment counts from the first payment. */
export function planInterval(rows: readonly PlanRow[]): number | null {
  if (!rows.length || rows.some((r) => !r.month)) return null;
  if (rows.length === 1) return rows[0].month!;
  const gap = rows[1].month! - rows[0].month!;
  return rows.every((r, i) => i === 0 || r.month! - rows[i - 1].month! === gap) ? gap : null;
}
/** What is wrong with a plan for this template and debt, or null. */
export function planProblem(labels: readonly string[], rows: readonly PlanRow[], debt: bigint, today: IsoDate, mode: "equal" | "regular" | "free" = planRegular(labels) ? "regular" : "free"): "template" | "dates" | "spacing" | "sum" | null {
  if (mode === "equal" || !planAllowed(labels)) return "template";
  const months = rows.every((r) => Number.isInteger(r.month) && r.month! > 0 && r.due === undefined);
  const fixed = rows.every((r) => !!r.due && r.month === undefined);
  if (!rows.length || (!months && !fixed)) return "dates";
  if (rows.some((r, i) => (months ? i > 0 && r.month! <= rows[i - 1].month! : r.due! <= (i ? rows[i - 1].due! : today)))) return "dates";
  if (mode === "regular" && planInterval(rows) === null) return "spacing";
  if (rows.some((r) => !/^[1-9]\d{0,17}$/.test(r.amount)) || rows.reduce((a, r) => a + BigInt(r.amount), 0n) !== debt) return "sum";
  return null;
}
/** The committee's numbers that follow from the plan: how many instalments and, when regular, how far apart. */
export function planNumbers(labels: readonly string[], rows: readonly PlanRow[]): Record<string, string> {
  const gap = planInterval(rows);
  return { [labels.includes("تعداد") ? "تعداد" : "تعداد اقساط"]: String(rows.length), ...(gap ? { "فاصله اقساط (ماه)": String(gap) } : {}) };
}
export const planDates = (start: IsoDate, rows: readonly PlanRow[]): IsoDate[] => rows.map((r) => r.due ?? addJalaliMonthsClamped(addDays(start, 10), r.month!));

// ------------------------------------------------------------------ amounts in words, digits, dates

/** Persian words for a whole number (rials), e.g. 37200000000 → «سی و هفت میلیارد و دویست میلیون». */
export function numberWords(nIn: bigint | number | string): string {
  let n = BigInt(nIn);
  if (n < 0n) return "منفی " + numberWords(-n);
  if (n === 0n) return "صفر";
  const one = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"];
  const teen = ["ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"];
  const ten = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"];
  const hun = ["", "یکصد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"];
  const scale = ["", "هزار", "میلیون", "میلیارد", "هزار میلیارد", "میلیون میلیارد"];
  const three = (x: number) => {
    const h = Math.floor(x / 100), r = x % 100, p: string[] = [];
    if (h) p.push(hun[h]);
    if (r >= 20) { p.push(ten[Math.floor(r / 10)]); if (r % 10) p.push(one[r % 10]); } else if (r >= 10) p.push(teen[r - 10]); else if (r) p.push(one[r]);
    return p.join(" و ");
  };
  const parts: string[] = [];
  let i = 0;
  while (n > 0n) {
    const g = Number(n % 1000n);
    if (g) parts.unshift(three(g) + (scale[i] ? " " + scale[i] : ""));
    n /= 1000n; i++;
  }
  return parts.join(" و ");
}
export const faDigits = (x: string | number | bigint) => toPersianDigits(String(x));
export const rialText = (r: bigint) => formatMoney(r, { unit: "rial", withUnit: false });
export const jalaliText = (iso: string) => faDigits(isoToJalali(iso));

/** Adds whole Jalali months, keeping the day where the month allows (31/30/29); pricing's addJalaliMonths refuses instead. */
export function addJalaliMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = isoToJalali(iso).split("/").map(Number);
  let mm = m - 1 + Math.round(months);
  const yy = y + Math.floor(mm / 12);
  mm = ((mm % 12) + 12) % 12 + 1;
  const max = mm <= 6 ? 31 : mm <= 11 ? 30 : 29;
  return jalaliToIso(`${yy}/${String(mm).padStart(2, "0")}/${String(Math.min(d, max)).padStart(2, "0")}`);
}

// ------------------------------------------------------------------ resolving a contract's values

export interface Cheque { issuer: string; sayad: string; bank: string; due_on: string; amount: bigint }
export interface ResolveInput {
  labels: readonly string[];
  /** contract number and date; the signing date once signed */
  system: { no: string; date: string; signed_on?: string | null; };
  fund: Record<string, string>;
  company: Record<string, string>;
  request: { title?: string | null; amount?: bigint | null; letter_no?: string | null; beneficiary?: string | null; beneficiary_id?: string | null; base_contract?: string | null; guarantee_kind?: string | null; guarantee_due?: string | null; letter_date?: string | null; vp_letter_no?: string | null; vp_letter_date?: string | null };
  /** the committee's values; money as bigint rials, other numbers as strings */
  committee: Record<string, string | bigint>;
  /** the committee's own instalments instead of equal ones (doc 10 C18) */
  plan?: readonly PlanRow[] | null;
  /** debt purchase: the approved cheques and their totals */
  debt?: { cheques: Cheque[]; face: bigint; price: bigint; last_due: string | null };
  /** guarantee: deposit and fee */
  guarantee?: { deposit: bigint; fee: bigint; due_on: string; framework_until?: string | null };
  /** a multiple-use contract's end date */
  until?: string | null;
  /** the text was changed for this company, so it may hold blanks the committee did not know */
  ownText?: boolean;
  /** what the staff typed (party, manual, and corrections of fund and company values) */
  manual: Record<string, string>;
}
export interface ResolvedField { label: string; source: FieldSource; value: string | string[]; missing: boolean; editable: boolean }

const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/[^\d.]/g, "")); return Number.isFinite(n) ? n : 0; };
const big = (v: unknown): bigint => (typeof v === "bigint" ? v : BigInt(Math.round(num(v))));

/** Instalment due dates: the first after operations and grace (one interval when there is neither), then every `every` months. */
export function instalmentDates(start: string, opts: { operationsMonths: number; graceMonths: number; count: number; everyMonths: number }): string[] {
  const first = addJalaliMonthsClamped(addDays(start, 10), opts.operationsMonths + opts.graceMonths || opts.everyMonths);
  return Array.from({ length: Math.max(0, opts.count) }, (_, i) => addJalaliMonthsClamped(first, i * opts.everyMonths));
}

/** Every field of a template with its value and source; empty values are listed as missing (not the signing date). */
export function resolveFields(x: ResolveInput): ResolvedField[] {
  const c = x.committee;
  const n = (k: string) => num(c[k]);
  const start = x.system.signed_on ?? x.system.date;
  const ops = n("مدت عملیات (ماه)") || n("مدت پرداخت (ماه)");
  const count = n("تعداد اقساط") || n("تعداد") || 0, every = n("فاصله اقساط (ماه)") || 1, grace = n("دوره تنفس (ماه)");
  const plan = x.plan?.length ? x.plan : null;
  const total = plan ? plan[plan.length - 1].month ?? 0 : n("مدت بازپرداخت (ماه)") ? ops + grace + n("مدت بازپرداخت (ماه)") : n("فاصله اقساط (ماه)") && count ? (ops + grace || every) + (count - 1) * every : ops + grace;
  const remaining = () => (c["مبلغ فروش اقساطی (عدد)"] === undefined ? null : big(c["مبلغ فروش اقساطی (عدد)"]) - big(c["مبلغ پیش‌پرداخت (عدد)"] ?? 0n));
  const dates = plan ? planDates(start, plan) : count ? instalmentDates(start, { operationsMonths: ops || 0, graceMonths: n("دوره تنفس (ماه)"), count, everyMonths: every }) : [];
  const instalment = () => {
    if (plan) return BigInt(plan[0].amount);
    const base = remaining() ?? c["مبلغ جعل (عدد)"] ?? c["مبلغ تسهیلات (عدد)"] ?? x.request.amount ?? 0n;
    return count ? (big(base) + big(c["مبلغ کارمزد (عدد)"] ?? 0n)) / BigInt(count) : null;
  };
  /** In a table of instalments the last one takes the remainder, so the rows add up to the debt. */
  const instalmentRows = (): bigint[] | null => {
    if (plan) return x.labels.includes("روز") ? plan.map((r) => BigInt(r.amount)) : null;
    const each = instalment();
    if (!count || each === null || !x.labels.includes("روز")) return null;
    const base = big(remaining() ?? c["مبلغ جعل (عدد)"] ?? c["مبلغ تسهیلات (عدد)"] ?? x.request.amount ?? 0n) + big(c["مبلغ کارمزد (عدد)"] ?? 0n);
    const last = base - each * BigInt(count - 1);
    return last === each ? null : [...Array.from({ length: count - 1 }, () => each), last];
  };
  const raw = (label: string, src: FieldSource): string | string[] | bigint | null => {
    if (src !== "committee" && src !== "calc" && src !== "rows" && src !== "system" && src !== "request" && x.manual[label] !== undefined) return x.manual[label];
    switch (src) {
      case "system":
        return label === "شماره قرارداد" ? x.system.no : label === "تاریخ قرارداد" ? jalaliText(start)
          : x.system.signed_on ? jalaliText(x.system.signed_on) : "";
      case "fund": return x.fund[label] ?? "";
      case "company": return x.company[label] ?? "";
      case "request": {
        const r = x.request;
        if (label === "شماره نامه درخواست") return r.letter_no ?? "";
        if (label === "نام مضمون‌له") return r.beneficiary ?? "";
        if (label === "شناسه ملی مضمون‌له") return faDigits(r.beneficiary_id ?? "");
        if (label === "موضوع قرارداد پایه") return r.base_contract ?? "";
        return label === "عنوان طرح" ? r.title ?? "" : label === "نوع ضمانت‌نامه" ? r.guarantee_kind ?? "" : label === "مبلغ ضمانت‌نامه (عدد)" ? r.amount ?? null
          : label === "تاریخ سررسید ضمانت‌نامه" ? (r.guarantee_due ? jalaliText(r.guarantee_due) : "") : label === "تاریخ نامه درخواست" ? (r.letter_date ? jalaliText(r.letter_date) : "")
          : label === "شماره نامه معاونت" ? faDigits(r.vp_letter_no ?? "") : label === "تاریخ نامه معاونت" ? (r.vp_letter_date ? jalaliText(r.vp_letter_date) : "") : "";
      }
      case "committee": return c[label] ?? "";
      case "calc": {
        const table = /^مبلغ قسط \((عدد|حروف)\)$/.test(label) ? instalmentRows() : null;
        if (table) return table.map((v) => (label.includes("حروف") ? numberWords(v) : rialText(v)));
        if (/\(حروف\)/.test(label)) {
          const base = label.replace("(حروف)", "(عدد)");
          const v = raw(base, classifyField(base));
          return v === null || v === "" || Array.isArray(v) ? "" : numberWords(big(v));
        }
        if (label === "مدت کل (ماه)") return total ? faDigits(total) : "";
        if (label === "ارزش اسمی دیون (عدد)") return x.debt?.face ?? null;
        if (label === "ثمن معامله (عدد)") return x.debt?.price ?? null;
        if (label === "مبلغ قسط (عدد)") return instalment();
        if (label === "تاریخ شروع") return jalaliText(start);
        if (label === "تاریخ پایان") {
          if (x.until) return jalaliText(x.until);
          if (x.debt) return x.debt.last_due ? jalaliText(x.debt.last_due) : "";
          if (x.guarantee) return jalaliText(x.guarantee.framework_until ?? x.guarantee.due_on);
          if (dates.length && (plan || !n("مدت بازپرداخت (ماه)"))) return jalaliText(dates[dates.length - 1]);
          const months = total || n("مدت مشارکت");
          return months ? jalaliText(addJalaliMonthsClamped(start, months)) : "";
        }
        if (label === "تاریخ اولین پرداخت") return jalaliText(addDays(start, 10));
        if (label === "تاریخ اولین قسط") return dates[0] ? jalaliText(dates[0]) : "";
        if (label === "مبلغ باقی‌مانده (عدد)") return remaining();
        if (label === "مبلغ قرض‌الحسنه (عدد)") return x.guarantee?.deposit ?? null;
        if (label === "کارمزد ضمانت‌نامه (عدد)") return x.guarantee?.fee ?? null;
        return "";
      }
      case "rows": {
        if (label === "روز" || label === "ماه" || label === "سال") return dates.map((d) => { const [y, m, dd] = isoToJalali(d).split("/"); return faDigits(label === "روز" ? dd : label === "ماه" ? m : y); });
        const ch = x.debt?.cheques ?? [];
        const map: Record<string, (q: Cheque) => string> = { "صادرکننده چک": (q) => q.issuer, "شماره چک": (q) => faDigits(q.sayad), "بانک": (q) => q.bank, "تاریخ سررسید": (q) => jalaliText(q.due_on), "مبلغ چک (ریال)": (q) => rialText(q.amount) };
        return map[label] ? ch.map(map[label]) : [];
      }
      default: return x.manual[label] ?? "";
    }
  };
  return x.labels.map((label) => {
    const source = classifyField(label);
    let v = raw(label, source);
    // a value the system does not have (no input for the calculation, nothing in the request, no rows) is the expert's to type
    // a new blank of one company's text whose name sounds like a term of the deal: the committee never gave it (doc 10 C23)
    const open = (["calc", "request", "rows"].includes(source) || (source === "committee" && c[label] === undefined && !!x.ownText)) && (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length));
    if (open) v = source === "rows" ? (x.manual[label] ?? "").split(/[،,\n]/).map((t) => t.trim()).filter(Boolean) : x.manual[label] ?? "";
    const value: string | string[] = Array.isArray(v) ? v : v === null || v === undefined ? "" : typeof v === "bigint" ? (isMoneyField(label) ? rialText(v) : faDigits(v)) : isMoneyField(label) && /^\d+$/.test(String(v)) ? rialText(BigInt(String(v))) : source === "committee" && /^\d+(\.\d+)?$/.test(String(v)) ? faDigits(String(v)).replace(".", "٫") : String(v);
    const missing = label !== "تاریخ امضا" && (Array.isArray(value) ? !value.length : !value.trim());
    return { label, source, value, missing, editable: EDITABLE_SOURCES.includes(source) || open };
  });
}

// ------------------------------------------------------------------ debt purchase, guarantee, slots

/** Price of a cheque (doc 10 C9): face − face × monthly rate × days ÷ 30 (rate in basis points, floor to the rial). */
export function debtPrice(face: bigint, monthlyBps: number, days: number): { discount: bigint; price: bigint } {
  const discount = days > 0 ? (face * BigInt(monthlyBps) * BigInt(days)) / (10000n * 30n) : 0n;
  return { discount, price: face - discount };
}
/** A cheque must fall due after today and within the committee's months (≤ 6). */
export function chequeDueOk(due: string, today: string, maxMonths: number): boolean {
  return due > today && due <= addJalaliMonthsClamped(today, maxMonths);
}
export const SAYAD_RE = /^\d{16}$/;

/** Deposit and fee of a guarantee (doc 10 C11): deposit %, annual fee by months started; or the higher deposit instead of a fee. */
export function guaranteeCost(amount: bigint, opts: { depositPct: number; altDepositPct: number; feeBps: number; days: number; alternative: boolean }): { deposit: bigint; fee: bigint; months: number } {
  const months = Math.max(1, Math.ceil(opts.days / 30));
  if (opts.alternative) return { deposit: (amount * BigInt(opts.altDepositPct)) / 100n, fee: 0n, months };
  return { deposit: (amount * BigInt(opts.depositPct)) / 100n, fee: (amount * BigInt(opts.feeBps) * BigInt(months)) / (10000n * 12n), months };
}

export interface Slot { date: string; from: string; to: string }
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Two to four slots on working days after today (Thursday, Friday and the given holidays closed), from < to (doc 10 C8). */
export function validateSlots(slots: Slot[], today: string, holidays: readonly string[] = []): string[] {
  const p: string[] = [];
  if (slots.length < 2 || slots.length > 4) p.push("between 2 and 4 slots");
  const seen = new Set<string>();
  for (const s of slots) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || !HHMM.test(s.from) || !HHMM.test(s.to)) { p.push("date YYYY-MM-DD, times HH:MM"); continue; }
    if (s.date <= today) p.push(`${s.date}: must be after today`);
    const wd = isoToUtcDate(s.date).getUTCDay(); // 4 Thursday, 5 Friday
    if (wd === 4 || wd === 5 || holidays.includes(s.date)) p.push(`${s.date}: not a working day`);
    if (s.from >= s.to) p.push(`${s.date}: from must be before to`);
    const k = `${s.date} ${s.from}`;
    if (seen.has(k)) p.push(`${k}: twice`); seen.add(k);
  }
  return p;
}

// ------------------------------------------------------------------ collateral

export const COLLATERAL_KINDS = ["cheque", "promissory", "guarantor", "property", "gold", "bank_guarantee", "cash_deposit", "securities", "other"] as const;
export type CollateralKind = (typeof COLLATERAL_KINDS)[number];
export const COLLATERAL_KIND_FA: Record<CollateralKind, string> = {
  cheque: "چک ضمانت با ظهرنویسی ضامنین", promissory: "سفته", guarantor: "ضامن", property: "وثیقه‌ی ملکی", gold: "طلا",
  bank_guarantee: "ضمانت‌نامه‌ی بانکی", cash_deposit: "سپرده‌ی نقدی", securities: "اوراق بهادار", other: "سایر",
};
/** What the committee decided for one contract: an amount (rials) or a quantity (guarantors, grams of gold). */
export interface CollateralItem { kind: CollateralKind; amount?: string | null; qty?: string | null; note?: string | null }

// ------------------------------------------------------------------ machines

export type ContractStatus = "draft" | "review" | "published" | "signed" | "final" | "cancelled";
/** doc 10 C7, C8: the expert drafts, the credit manager approves (or returns), the company signs digitally, then in person. */
export const CONTRACT: Machine<ContractStatus> = { draft: ["review", "cancelled"], review: ["draft", "published", "cancelled"], published: ["signed", "cancelled"], signed: ["final", "cancelled"], final: ["cancelled"], cancelled: [] };

export type FrameworkStatus = "pending" | "signed" | "active" | "closed";
/** doc 10 C6: a multiple-use contract is signed in person, then activated by the fund manager. */
export const FRAMEWORK: Machine<FrameworkStatus> = { pending: ["signed", "closed"], signed: ["active", "closed"], active: ["closed"], closed: [] };

export type PayoutStatus = "prepared" | "approved" | "sent" | "completed" | "failed" | "cancelled";
/** doc 10 C10: like a disbursement (doc 09 S18). */
export const SERVICE_PAYOUT: Machine<PayoutStatus> = { prepared: ["approved", "cancelled"], approved: ["sent", "cancelled", "completed"], sent: ["completed", "failed"], completed: [], failed: [], cancelled: [] };

/** The company's request for a facility's next payment (doc 10 C14). */
export type PaymentStageStatus = "submitted" | "returned" | "confirmed" | "approved" | "paid" | "closed";
export const PAYMENT_STAGE: Machine<PaymentStageStatus> = { submitted: ["returned", "confirmed", "closed"], confirmed: ["approved", "submitted", "closed"], returned: ["submitted", "closed"], approved: ["paid"], paid: [], closed: [] };
/**
 * A facility's first payment: the contract's «مبلغ پرداخت مرحله اول» is its ceiling when the template has one; when the
 * contract only says in how many stages it is paid, an equal share is suggested. The rest is paid in later stages.
 */
export function firstPayment(approved: bigint, committee: Record<string, unknown>): { max: bigint; suggested: bigint } {
  const first = String(committee["مبلغ پرداخت مرحله اول"] ?? ""), n = String(committee["تعداد مراحل پرداخت"] ?? "");
  if (/^[1-9]\d*$/.test(first)) { const f = BigInt(first) < approved ? BigInt(first) : approved; return { max: f, suggested: f }; }
  return { max: approved, suggested: /^[1-9]\d?$/.test(n) ? approved / BigInt(n) : approved };
}

export type GuaranteeStatus = "pending_payment" | "paid" | "issued" | "returned" | "cancelled";
export const GUARANTEE: Machine<GuaranteeStatus> = { pending_payment: ["paid", "cancelled"], paid: ["issued", "cancelled"], issued: ["returned"], returned: [], cancelled: [] };

export type ChequeStatus = "draft" | "sent" | "ok" | "fix" | "out" | "collected" | "bounced";
export const CHEQUE: Machine<ChequeStatus> = { draft: ["sent"], sent: ["ok", "fix", "out"], fix: ["sent", "out"], ok: ["collected", "bounced", "out"], out: [], collected: [], bounced: ["collected"] };

/** A multiple-use contract's ceiling may not exceed the credit limit; a drawdown must fit both (doc 10 C6). */
export function frameworkFits(input: { ceiling: bigint; used: bigint; limitAvailable: bigint; amount: bigint }): "ok" | "over_ceiling" | "over_limit" {
  if (input.used + input.amount > input.ceiling) return "over_ceiling";
  if (input.amount > input.limitAvailable) return "over_limit";
  return "ok";
}
