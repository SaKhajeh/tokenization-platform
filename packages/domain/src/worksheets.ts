/**
 * Worksheets (doc 09 S21–S24, phase 3): what a company fills in after its letter fits the credit limit — the fund's
 * «کاربرگ» for each facility route, with the cost appendices (P1–P8, P2 kept simple), target indicators, documents and
 * the one-page pre-defense summary; and the fund's «فرم درخواست ضمانت‌نامه» for a guarantee (fields 1–19 + the
 * representative who collects the original).
 *
 * The definitions drive both the company app's forms and the server's checks: `worksheetMissing` lists what is still
 * needed, `worksheetAmount` is the requested amount (Σ "from the facility" of the cost table, or the guarantee amount).
 * Money is rials as decimal strings, like the rest of the API.
 */
import type { FacilityRoute, ServiceKind } from "./services.js";

export type CostCode = "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7" | "P8";
export const COST_FA: Record<CostCode, string> = {
  P1: "ماشین‌آلات و تجهیزات تولیدی و آزمایشگاهی", P2: "تجهیزات اداری", P3: "قطعات و مواد اولیه‌ی مصرفی", P4: "خرید خدمات و برون‌سپاری",
  P5: "اخذ مجوز، تأییدیه و استاندارد", P6: "حقوق و دستمزد پرسنل مرتبط", P7: "سایر (انرژی، ارتباطات، اجاره، بالاسری)", P8: "هزینه‌های عمرانی و تأسیسات عمومی",
};
export const COST_HINT: Partial<Record<CostCode, string>> = {
  P1: "برای هر تجهیز: مشخصات فنی، تعداد، داخلی یا خارجی و کشور سازنده؛ برای خرید ارزی نرخ و تاریخ ارز.",
  P2: "ساده: شرح، تعداد و مبلغ هر قلم کافی است.",
  P3: "پیش‌فاکتور برای همه‌ی اقلام لازم است (به‌جز لیزینگ).",
  P6: "بر اساس آخرین لیست بیمه؛ سهم بیمه‌ی کارفرما (۲۳٪) را در مبلغ بیاورید.",
  P8: "فقط در صورت پیشرفت دست‌کم ۸۰٪ بخش عمرانی پذیرفته می‌شود.",
};
/** A service with a cost table: the credit line's routes and the fund's internal facilities (doc 10 C3). */
export type WorksheetRoute = FacilityRoute | "internal";
const routeOf = (s: ServiceKind): WorksheetRoute | null => (s === "guarantee" || s === "debt" ? null : s);
export const ROUTE_COSTS: Record<WorksheetRoute, CostCode[]> = {
  prototype: ["P1", "P2", "P3", "P4", "P5", "P6", "P7"], preindustrial: ["P1", "P3", "P4", "P5", "P6"], industrial: ["P1", "P5", "P8"],
  growth: ["P3", "P4", "P6", "P7"], contract: ["P3", "P4", "P6", "P7"], leasing: ["P3", "P4", "P6"], istisna: ["P3", "P4", "P6"],
  // the general worksheet of an internal facility: any cost line but P8 (doc 10 C3)
  internal: ["P1", "P2", "P3", "P4", "P5", "P6", "P7"],
};

export type DocKey =
  | "consultant" | "costTables" | "prodPlan" | "upgrade" | "supervision" | "sitePhoto" | "productPhoto" | "licenses" | "cpm" | "econ" | "contractTable"
  | "pricing" | "preInvoice" | "serialPhoto" | "wipPhoto" | "buyerSite" | "buildPlan" | "buyerGazette" | "gContract" | "gForm";
export const DOC_FA: Record<DocKey, [string, string]> = {
  consultant: ["گزارش مشاور فنی متخصص", "طبق قالب صندوق، با آخرین مدرک تحصیلی و رزومه‌ی مشاور."],
  costTables: ["جداول هزینه‌کرد با پیش‌فاکتورها", "جدول هر ردیف هزینه طبق قالب؛ پیش‌فاکتور اقلام."],
  prodPlan: ["برنامه‌ی تولید", "تقاضای بازار، برنامه‌ی تولید، سهم بازار، قیمت تمام‌شده و فروش، حاشیه‌ی سود."],
  upgrade: ["جدول ارتقا", "مشخصات فعلی و آتی، درصد تغییر (دست‌کم ۳۰٪ به تأیید مشاور فنی)."],
  supervision: ["برنامه‌ی نظارتی مهر و امضاشده", "طبق قالب صندوق."],
  sitePhoto: ["تصویر محل اجرای طرح", ""], productPhoto: ["تصویر محصول طرح", ""],
  licenses: ["مجوزها و تأییدیه‌های محصول", "در صورت وجود"],
  cpm: ["برنامه‌ی زمانی و مسیر بحرانی (CPM)", "زمان‌بندی خرید تجهیزات و تحقق اهداف طرح."],
  econ: ["شاخص‌های اقتصادی طرح", "IRR، NPV، MIRR و دوره‌ی بازگشت سرمایه."],
  contractTable: ["جدول اطلاعات قراردادهای جاری با تأیید کارفرما", "مهر و امضای کارفرما روی جدول الزامی است."],
  pricing: ["جدول کارشناسی قیمت‌گذاری محصول", "بهای تمام‌شده، قیمت فروش و حاشیه‌ی سود، با نظر مشاور فنی."],
  preInvoice: ["پیش‌فاکتور یا قرارداد فروش محصول", "مبلغ بدون ارزش افزوده و تاریخ صدور."],
  serialPhoto: ["تصویر محصول آماده با شماره‌ی سریال", "شماره‌ی سریال روی دستگاه خوانا باشد."],
  wipPhoto: ["تصویر محصول در جریان ساخت", ""], buyerSite: ["تصویر محل فعالیت خریدار", ""],
  buildPlan: ["برنامه‌ی اجرایی ساخت محصول", "شرح فعالیت‌ها، ماه‌های اجرا و هزینه‌ی هر فعالیت."],
  buyerGazette: ["آخرین روزنامه‌ی رسمی و فهرست سهامداران خریدار", "به‌دلیل همپوشانی مدیران یا سهامداران."],
  gContract: ["قرارداد یا آگهی مناقصه‌ای که ضمانت‌نامه را خواسته است", ""],
  gForm: ["متن یا فرم ضمانت‌نامه‌ی ذی‌نفع", "در صورت وجود"],
};
const ROUTE_DOCS: Record<WorksheetRoute, DocKey[]> = {
  internal: ["costTables", "prodPlan", "sitePhoto"],
  prototype: ["consultant", "costTables", "prodPlan", "supervision", "sitePhoto", "productPhoto"],
  preindustrial: ["consultant", "costTables", "prodPlan", "supervision", "sitePhoto", "productPhoto"],
  industrial: ["consultant", "costTables", "prodPlan", "supervision", "cpm", "econ", "sitePhoto", "productPhoto"],
  growth: ["costTables", "prodPlan", "supervision", "sitePhoto", "productPhoto"],
  contract: ["contractTable", "costTables", "prodPlan", "supervision", "productPhoto"],
  leasing: ["preInvoice", "serialPhoto", "pricing", "costTables", "buyerSite"],
  istisna: ["wipPhoto", "buildPlan", "pricing", "costTables", "supervision", "buyerSite", "preInvoice"],
};
/** Pre-defense template per route (doc 09 open point 2: leasing and istisna have none). */
export const PREDEFENSE: Record<WorksheetRoute, "prototype" | "production" | "wc" | null> = {
  prototype: "prototype", preindustrial: "production", industrial: "production", growth: "wc", contract: "wc", leasing: null, istisna: null, internal: null,
};
export const TWO_PARTY: readonly string[] = ["leasing", "istisna"];
/** The pre-defense template of a service (none for the guarantee, debt purchase and internal facilities). */
export const predefenseOf = (s: ServiceKind) => { const r = routeOf(s); return r ? PREDEFENSE[r] : null; };

export const GUARANTEE_TYPES: [string, string][] = [["bid", "شرکت در مناقصه"], ["advance", "پیش‌پرداخت"], ["performance", "حسن انجام تعهدات"], ["retention", "استرداد کسور وجه‌الضمان"], ["other", "سایر"]];
export const EMPLOYER_KIND: [string, string][] = [["exec", "دستگاه اجرایی"], ["gov", "شرکت دولتی"], ["public", "نهاد عمومی غیردولتی"], ["private", "شرکت خصوصی"]];
export const FEE_MODE: [string, string][] = [["deposit", "ودیعه‌ی کامل بدون کارمزد"], ["fee", "ودیعه و کارمزد"]];

// ------------------------------------------------------------------ the data a worksheet holds
export interface CostLine { total?: string; own?: string; items?: { title?: string; qty?: string; amount?: string }[] }
export interface ContractRow { id: string; employer?: string; subject?: string; amount?: string; notify?: string; prepay?: string; prepayDate?: string; received?: string; months?: string; spent?: string; remaining?: string; docs?: Record<string, string> }
export interface Worksheet {
  // company and project (facilities)
  project?: string; product?: string; site?: string; ownership?: string; area?: string; capacity?: string; lineType?: string; ghazal?: string;
  // route details
  goal?: string; sampleCount?: string; targetLicense?: string; licenseIssuer?: string; opPlan?: string; sample?: string; trialQty?: string; trialMonths?: string;
  capFrom?: string; capTo?: string; capUnit?: string; installSite?: string; installReady?: string; irr?: string; npv?: string; payback?: string;
  prodFrom?: string; prodTo?: string; prodUnit?: string;
  spec?: { param?: string; current?: string; target?: string }[];
  equipment?: { name?: string; qty?: string; origin?: string }[];
  tests?: { name?: string; lab?: string }[];
  contracts?: ContractRow[];
  stages?: { name?: string; from?: string; to?: string; cost?: string }[];
  // leasing / istisna: the buyer (who receives the facility)
  buyerKind?: string; buyerName?: string; buyerId?: string; buyerMobile?: string; buyerActivity?: string; buyerAddress?: string; buyerNeed?: string; endUser?: string; overlap?: string;
  invoiceDate?: string; invoiceAmount?: string; serial?: string; infra?: string; progress?: string; buildStatus?: string;
  // costs, targets, pre-defense
  costs?: Partial<Record<CostCode, CostLine>>;
  targets?: { qtyFrom?: string; qtyTo?: string; salesFrom?: string; salesTo?: string; jobsFrom?: string; jobsTo?: string; capitalFrom?: string; capitalTo?: string };
  pre?: { goal?: string; need?: string; out?: string; expert?: string };
  // guarantee (the fund's form): 1–19 and the representative
  contactName?: string; contactMobile?: string; companyPhone?: string; repName?: string; repNc?: string;
  gType?: string; gTypeOther?: string; gAmount?: string; gMonths?: string; contractNo?: string; contractAmount?: string; changePct?: string;
  beneficiary?: string; benNid?: string; benKind?: string; benPhone?: string; feeMode?: string;
  // documents: slot → document id
  docs?: Partial<Record<DocKey | string, string>>;
}

const big = (s: string | undefined) => { try { const v = BigInt(String(s ?? "").trim() || "0"); return v > 0n ? v : 0n; } catch { return 0n; } };
const has = (s: unknown) => typeof s === "string" ? s.trim().length > 0 : s !== undefined && s !== null;
const digits = (s: string | undefined) => String(s ?? "").replace(/\D/g, "");

/** The amount asked for: the guarantee amount, or Σ max(0, total − own) over the route's cost lines. */
export function worksheetAmount(service: ServiceKind, w: Worksheet): bigint {
  if (service === "guarantee") return big(w.gAmount);
  const r = routeOf(service);
  if (!r) return 0n;
  return ROUTE_COSTS[r].reduce((a, p) => {
    const c = w.costs?.[p] ?? {};
    const t = big(c.total), o = big(c.own);
    return a + (t > o ? t - o : 0n);
  }, 0n);
}
export function worksheetOwnShare(service: ServiceKind, w: Worksheet): { total: bigint; own: bigint } {
  const r = routeOf(service);
  if (!r) return { total: 0n, own: 0n };
  return ROUTE_COSTS[r].reduce((a, p) => ({ total: a.total + big(w.costs?.[p]?.total), own: a.own + big(w.costs?.[p]?.own) }), { total: 0n, own: 0n });
}

export type StepKey = "company" | "detail" | "costs" | "targets" | "docs" | "pre" | "review";
export function worksheetSteps(service: ServiceKind): [StepKey, string][] {
  if (service === "guarantee") return [["company", "ضمانت‌نامه‌خواه و نماینده"], ["detail", "ضمانت‌نامه، قرارداد و ذی‌نفع"], ["docs", "مدارک"], ["review", "مرور و ارسال"]];
  const r = routeOf(service);
  if (!r) return [];
  const t = { prototype: "هدف نمونه‌سازی", preindustrial: "نمونه، پایلوت و آزمون", industrial: "توسعه‌ی خط تولید", growth: "افزایش تولید", contract: "قراردادهای جاری", leasing: "خریدار و محصول", istisna: "سفارش ساخت و مراحل", internal: "هدف و برنامه‌ی طرح" }[r];
  return [["company", "شرکت و طرح"], ["detail", t], ["costs", "هزینه‌ها و مبلغ"], ["targets", "شاخص‌های هدف"], ["docs", "مدارک"], ...(PREDEFENSE[r] ? [["pre", "پیش‌دفاع"] as [StepKey, string]] : []), ["review", "مرور و ارسال"]];
}

/** Document slots of this worksheet (some depend on answers). `optional` slots are never required. */
export function worksheetDocs(service: ServiceKind, w: Worksheet): { key: DocKey; optional: boolean }[] {
  if (service === "guarantee") return [{ key: "gContract", optional: false }, { key: "gForm", optional: true }];
  const r = routeOf(service);
  if (!r) return [];
  const list: { key: DocKey; optional: boolean }[] = ROUTE_DOCS[r].map((key) => ({ key, optional: false }));
  if ((service === "prototype" || service === "preindustrial") && w.goal === "upgrade") list.splice(1, 0, { key: "upgrade", optional: false });
  if (service === "leasing" && w.overlap === "yes") list.push({ key: "buyerGazette", optional: false });
  list.push({ key: "licenses", optional: true });
  return list;
}

export interface Missing { key: string; fa: string; step: StepKey }
/** Everything still needed before the worksheet can be sent (the form shows all of them, with a link to the step). */
export function worksheetMissing(service: ServiceKind, w: Worksheet): Missing[] {
  const m: Missing[] = [];
  const need = (ok: unknown, key: string, fa: string, step: StepKey) => { if (!ok) m.push({ key, fa, step }); };
  const t = (k: keyof Worksheet, fa: string, step: StepKey) => need(has(w[k]), k, fa, step);
  if (service === "guarantee") {
    t("contactName", "نام رابط شرکت", "company"); need(digits(w.contactMobile).length === 11, "contactMobile", "شماره‌ی همراه رابط (۱۱ رقم)", "company"); t("companyPhone", "شماره‌ی تلفن شرکت", "company");
    t("repName", "نماینده‌ی دریافت اصل ضمانت‌نامه", "company"); need(digits(w.repNc).length === 10, "repNc", "کد ملی نماینده (۱۰ رقم)", "company");
    t("gType", "نوع ضمانت‌نامه", "detail"); if (w.gType === "other") t("gTypeOther", "شرح نوع ضمانت‌نامه", "detail");
    need(big(w.gAmount) > 0n, "gAmount", "مبلغ ضمانت‌نامه", "detail"); need(Number(digits(w.gMonths)) > 0, "gMonths", "مدت ضمانت‌نامه (ماه)", "detail");
    t("project", w.gType === "bid" ? "موضوع مناقصه" : "موضوع قرارداد", "detail");
    if (w.gType !== "bid") { t("contractNo", "شماره‌ی قرارداد", "detail"); need(big(w.contractAmount) > 0n, "contractAmount", "مبلغ قرارداد", "detail"); t("changePct", "درصد مجاز تغییرات مبلغ قرارداد", "detail"); }
    t("beneficiary", "نام ذی‌نفع (کارفرما)", "detail"); need(digits(w.benNid).length === 11, "benNid", "شناسه‌ی ملی کارفرما (۱۱ رقم)", "detail");
    t("benKind", "نوع شخصیت حقوقی کارفرما", "detail"); t("benPhone", "شماره‌ی رابط کارفرما", "detail"); t("feeMode", "نحوه‌ی پرداخت کارمزد و ودیعه", "detail");
  } else if (service === "internal") {
    // the general worksheet (doc 10 C3): no Ghazal, no pre-defense
    t("project", "عنوان طرح", "company"); t("product", "محصول یا خدمت طرح", "company"); t("site", "نشانی محل اجرای طرح", "company");
    t("goal", "هدف و نیاز به تسهیلات", "detail"); t("opPlan", "برنامه‌ی اجرای طرح", "detail");
    need(worksheetAmount(service, w) > 0n, "costs", "هزینه‌ها و مبلغ درخواستی", "costs");
  } else if (service !== "debt") {
    t("project", "عنوان طرح", "company"); t("product", "محصول دانش‌بنیان طرح", "company"); need(w.ghazal === "yes", "ghazal", "پروفایل غزال به‌روز است", "company");
    if (!TWO_PARTY.includes(service)) { t("site", "نشانی محل اجرای طرح", "company"); t("capacity", "ظرفیت تولید فعلی", "company"); }
    if (service === "prototype") {
      t("goal", "هدف تسهیلات", "detail");
      if (w.goal === "upgrade") need((w.spec ?? []).some((r) => has(r.param) && has(r.current) && has(r.target)), "spec", "دست‌کم یک مشخصه‌ی فنی برای ارتقا", "detail");
      if (w.goal === "limited") { t("sampleCount", "تعداد نمونه", "detail"); t("targetLicense", "مجوز یا تأییدیه‌ی هدف", "detail"); }
    }
    if (service === "preindustrial") { t("sample", "شرح نمونه‌ی موجود", "detail"); t("goal", "هدف پایلوت", "detail"); t("trialQty", "مقدار تولید آزمایشی", "detail"); }
    if (service === "industrial") { t("goal", "هدف توسعه‌ی خط", "detail"); t("capFrom", "ظرفیت فعلی", "detail"); t("capTo", "ظرفیت هدف", "detail"); need((w.equipment ?? []).some((r) => has(r.name)), "equipment", "دست‌کم یک تجهیز", "detail"); }
    if (service === "growth") { t("prodFrom", "تولید فعلی", "detail"); t("prodTo", "تولید هدف", "detail"); }
    if (service === "contract") need((w.contracts ?? []).some((c) => has(c.employer) && big(c.amount) > 0n), "contracts", "دست‌کم یک قرارداد جاری با کارفرما و مبلغ", "detail");
    if (TWO_PARTY.includes(service)) {
      t("buyerName", "نام خریدار", "detail"); need([10, 11].includes(digits(w.buyerId).length), "buyerId", "شناسه یا کد ملی خریدار", "detail"); t("buyerNeed", "دلیل نیاز خریدار به محصول", "detail");
      if (service === "leasing") { t("serial", "شماره‌ی سریال محصول", "detail"); need(big(w.invoiceAmount) > 0n, "invoiceAmount", "مبلغ پیش‌فاکتور", "detail"); }
      if (service === "istisna") { t("progress", "پیشرفت ساخت", "detail"); need((w.stages ?? []).some((s) => has(s.name) && big(s.cost) > 0n), "stages", "برنامه‌ی مراحل ساخت با هزینه", "detail"); }
    }
    need(worksheetAmount(service, w) > 0n, "costs", "هزینه‌ها و مبلغ درخواستی", "costs");
    const pre = predefenseOf(service);
    if (pre) need(has(w.pre?.goal) && has(w.pre?.need) && has(w.pre?.out), "pre", "خلاصه‌ی پیش‌دفاع", "pre");
  }
  for (const d of worksheetDocs(service, w)) if (!d.optional) need(has(w.docs?.[d.key]), `doc.${d.key}`, DOC_FA[d.key][0], "docs");
  return m;
}

/** Every document id the worksheet refers to (the server checks they belong to the company). */
export function worksheetDocIds(w: Worksheet): string[] {
  const ids = Object.values(w.docs ?? {}).filter((x): x is string => typeof x === "string" && x.length > 0);
  for (const c of w.contracts ?? []) ids.push(...Object.values(c.docs ?? {}).filter((x): x is string => typeof x === "string" && x.length > 0));
  return [...new Set(ids)];
}

/** A one-page pre-defense draft made from the worksheet (the company edits it). */
export function preDefenseDraft(service: ServiceKind, w: Worksheet): { goal: string; need: string; out: string } {
  const p = w.product || "محصول طرح";
  const goal = {
    prototype: w.goal === "upgrade" ? `ارتقای ${p} در ${(w.spec ?? []).filter((x) => x.param).length} مشخصه‌ی فنی (دست‌کم ۳۰٪)` : `تولید ${w.sampleCount || "…"} نمونه از ${p} برای اخذ ${w.targetLicense || "مجوز"}`,
    preindustrial: `آماده‌سازی خط و تولید آزمایشی ${w.trialQty || "…"} از ${p} و انجام آزمون‌های لازم`,
    industrial: `توسعه‌ی خط ${p}: ظرفیت از ${w.capFrom || "…"} به ${w.capTo || "…"} ${w.capUnit || ""}`.trim(),
    growth: `افزایش تولید ${p} از ${w.prodFrom || "…"} به ${w.prodTo || "…"} ${w.prodUnit || ""}`.trim(),
    contract: `تأمین کسری منابع ${(w.contracts ?? []).length} قرارداد جاری (${(w.contracts ?? []).map((c) => c.employer).filter(Boolean).join("، ") || "…"}) برای تولید ${p}`,
  }[service as "prototype"] ?? "";
  const tg = w.targets ?? {};
  const need = `${tg.salesTo ? `فروش دانش‌بنیان از ${tg.salesFrom || "…"} به ${tg.salesTo} ریال` : "اثر بر فروش: …"}؛ ${tg.jobsTo ? `اشتغال بیمه‌ای از ${tg.jobsFrom || "…"} به ${tg.jobsTo} نفر` : "اثر بر اشتغال: …"}. توجیه اقتصادی را کامل کنید.`;
  const out = `${tg.qtyTo ? `تولید ${tg.qtyTo} ${w.capUnit || w.prodUnit || "واحد"}` : "مقدار تولید: …"}${w.targetLicense ? `؛ اخذ ${w.targetLicense}` : ""}`;
  return { goal, need, out };
}

/** The buyer of a leasing or istisna request, as the fund sees it (doc 09 S23). */
export type BuyerState = "not_registered" | "invited" | "no_case" | "review" | "valid";
export const BUYER_FA: Record<BuyerState, [string, string]> = {
  not_registered: ["در سامانه ثبت‌نام نکرده", "neutral"], invited: ["پیامک دعوت ارسال شد", "info"], no_case: ["ثبت‌نام کرده — بدون پرونده‌ی اعتباری", "warning"],
  review: ["پرونده‌ی خریدار در دست بررسی", "warning"], valid: ["حد اعتباری معتبر", "success"],
};

/** Labels of the worksheet's single fields, as the company's form shows them (the reviewer's read-only view uses them). */
export const FIELD_FA: Partial<Record<keyof Worksheet, string>> = {
  project: "نام طرح", product: "محصول دانش‌بنیان موضوع طرح", site: "نشانی محل تولید یا اجرای طرح", ownership: "وضعیت محل", area: "متراژ (متر مربع)",
  capacity: "ظرفیت تولید فعلی", lineType: "نوع خط تولید", ghazal: "محصول در غزال",
  goal: "هدف", sampleCount: "تعداد نمونه", targetLicense: "مجوز یا تأییدیه‌ی هدف", licenseIssuer: "مرجع صدور", opPlan: "برنامه‌ی عملیاتی",
  sample: "نمونه‌ی موجود و وضعیت آن", trialQty: "مقدار تولید آزمایشی", trialMonths: "مدت تولید آزمایشی (ماه)",
  capFrom: "ظرفیت فعلی", capTo: "ظرفیت هدف", capUnit: "واحد ظرفیت", installSite: "نشانی محل نصب", installReady: "آمادگی محل",
  irr: "IRR (٪)", npv: "NPV", payback: "دوره‌ی بازگشت سرمایه (سال)", prodFrom: "تولید فعلی", prodTo: "تولید هدف", prodUnit: "واحد",
  buyerKind: "نوع خریدار", buyerName: "نام خریدار", buyerId: "شناسه‌ی ملی خریدار", buyerMobile: "همراه مدیر خریدار", buyerActivity: "موضوع فعالیت خریدار",
  buyerAddress: "نشانی محل فعالیت خریدار", buyerNeed: "دلیل نیاز خریدار", endUser: "خریدار مصرف‌کننده‌ی نهایی است؟", overlap: "همپوشانی مدیران یا سهامداران",
  invoiceDate: "تاریخ پیش‌فاکتور یا قرارداد", invoiceAmount: "مبلغ بدون ارزش افزوده", serial: "شماره‌ی سریال محصول", infra: "نیازهای زیرساختی نصب",
  progress: "پیشرفت ساخت (٪)", buildStatus: "وضعیت فعلی ساخت",
  contactName: "نام رابط شرکت", contactMobile: "همراه رابط", companyPhone: "تلفن شرکت", repName: "نماینده‌ی دریافت اصل", repNc: "کد ملی نماینده",
  gType: "نوع ضمانت‌نامه", gTypeOther: "نوع (سایر)", gAmount: "مبلغ ضمانت‌نامه", gMonths: "مدت (ماه)", contractNo: "شماره‌ی قرارداد",
  contractAmount: "مبلغ قرارداد", changePct: "درصد مجاز تغییرات", beneficiary: "ذی‌نفع", benNid: "شناسه‌ی ملی کارفرما", benKind: "شخصیت حقوقی کارفرما",
  benPhone: "تلفن رابط کارفرما", feeMode: "نحوه‌ی پرداخت",
};
/** Fields holding rials (shown as tomans). */
export const MONEY_FIELDS: (keyof Worksheet)[] = ["gAmount", "contractAmount", "invoiceAmount", "npv"];
