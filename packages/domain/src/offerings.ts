/**
 * Crowdfunding offerings (doc 09 S14–S16). A project the fund selected for crowdfunding (investment request →
 * crowdfunding application → committee) gets offering terms prepared by the tokenisation officer and published by the
 * fund manager. Every verified company except the project's own may subscribe from its wallet while the window is open.
 * Issuance (tokens), disbursement and payouts follow in the next round.
 */
import { addDays, daysBetween, isoToJalali, parseIso, type IsoDate } from "./jalali.js";
import { toPersianDigits, type Rial } from "./money.js";
import { parseRate, returnPerUnit } from "./returnEngine.js";
import type { UnderSubscriptionRule } from "./subscription.js";

export interface OfferingTerms {
  face_value_per_unit: string; // rials
  target_amount: string; // rials, a multiple of the face value
  min_amount: string | null; // keep_raised: the least that is issued; null = any amount
  under_subscription_rule: UnderSubscriptionRule;
  investor_rate: string; // annual, "0.23"
  applicant_rate: string; // annual, ≥ investor_rate (D26: the spread is the fund's)
  duration_days: number; // from issue to maturity
  subscription_open_on: IsoDate;
  subscription_close_on: IsoDate;
  close_on_target: boolean;
  min_units_per_org: number;
  max_units_per_org: number | null;
  /** What the project company pays the fund for (doc 10 C26); shown to investors with the amount. */
  fund_services?: FundService[];
  /** Fixed by the server when the terms are saved. Offerings before C26 have none and follow the rate policy. */
  repayment_order?: "investors_first";
}

/** The fund's services to the project company, paid by the difference of the two rates. */
export const FUND_SERVICES = {
  assessment: "ارزیابی اعتباری شرکت و بررسی طرح",
  offering: "معرفی طرح، برگزاری پذیره‌نویسی و ثبت واحدها",
  collateral: "دریافت، نگهداری و وصول تضامین",
  monitoring: "نظارت بر اجرای طرح و مصرف وجوه",
  payments: "مدیریت پرداخت به شرکت، بازپرداخت و تسویه",
} as const;
export type FundService = keyof typeof FUND_SERVICES;

export const DEFAULT_FACE_VALUE = "10000000"; // 1,000,000 toman per unit
export const MAX_WINDOW_DAYS = 90;

export interface TermsProblem { field: keyof OfferingTerms; fa: string }

const rateOk = (s: string) => { try { const r = parseRate(s); return r.num > 0n && r.num < r.den; } catch { return false; } };
const lt = (a: string, b: string) => { const x = parseRate(a), y = parseRate(b); return x.num * y.den < y.num * x.den; };

/** Every problem with the terms (the form shows all of them). `today` blocks an opening date in the past. */
export function validateOfferingTerms(t: OfferingTerms, requestedAmount?: Rial, today?: IsoDate): TermsProblem[] {
  const p: TermsProblem[] = [];
  const add = (field: keyof OfferingTerms, fa: string) => p.push({ field, fa });
  let face = 0n, target = 0n;
  try { face = BigInt(t.face_value_per_unit); } catch { /* reported below */ }
  try { target = BigInt(t.target_amount); } catch { /* reported below */ }
  if (face <= 0n) add("face_value_per_unit", "قیمت هر واحد باید مثبت باشد.");
  if (target <= 0n) add("target_amount", "مبلغ هدف باید مثبت باشد.");
  if (face > 0n && target > 0n && target % face !== 0n) add("target_amount", "مبلغ هدف باید مضرب قیمت هر واحد باشد.");
  if (requestedAmount !== undefined && target > requestedAmount) add("target_amount", "مبلغ هدف از مبلغ مصوب درخواست بیشتر است.");
  if (t.under_subscription_rule === "keep_raised" && t.min_amount !== null) {
    let min = -1n;
    try { min = BigInt(t.min_amount); } catch { /* below */ }
    if (min <= 0n || min > target || (face > 0n && min % face !== 0n)) add("min_amount", "حداقل مبلغ انتشار باید مثبت، مضرب قیمت واحد و کمتر از مبلغ هدف باشد.");
  }
  if (t.under_subscription_rule === "all_or_nothing" && t.min_amount !== null) add("min_amount", "در قاعده‌ی «همه یا هیچ» حداقل مبلغ معنا ندارد.");
  if (!rateOk(t.investor_rate)) add("investor_rate", "نرخ سود سرمایه‌گذار باید بین صفر و ۱۰۰٪ باشد.");
  if (!rateOk(t.applicant_rate)) add("applicant_rate", "نرخ تأمین مالی شرکت باید بین صفر و ۱۰۰٪ باشد.");
  if (rateOk(t.investor_rate) && rateOk(t.applicant_rate) && lt(t.applicant_rate, t.investor_rate)) add("applicant_rate", "نرخ شرکت نباید از نرخ سرمایه‌گذار کمتر باشد.");
  if (!Number.isInteger(t.duration_days) || t.duration_days < 30 || t.duration_days > 3650) add("duration_days", "مدت باید بین ۳۰ تا ۳۶۵۰ روز باشد.");
  let datesOk = true;
  try { parseIso(t.subscription_open_on); parseIso(t.subscription_close_on); } catch { datesOk = false; add("subscription_open_on", "تاریخ‌های پذیره‌نویسی معتبر نیست."); }
  if (datesOk) {
    const span = daysBetween(t.subscription_open_on, t.subscription_close_on);
    if (span < 0) add("subscription_close_on", "پایان پذیره‌نویسی باید پس از شروع آن باشد.");
    if (span > MAX_WINDOW_DAYS) add("subscription_close_on", `پذیره‌نویسی حداکثر ${MAX_WINDOW_DAYS} روز است.`);
    if (today && t.subscription_close_on < today) add("subscription_close_on", "پایان پذیره‌نویسی گذشته است.");
  }
  const units = face > 0n ? target / face : 0n;
  if (!Number.isInteger(t.min_units_per_org) || t.min_units_per_org < 1) add("min_units_per_org", "حداقل خرید هر شرکت دست‌کم یک واحد است.");
  else if (units > 0n && BigInt(t.min_units_per_org) > units) add("min_units_per_org", "حداقل خرید از کل واحدها بیشتر است.");
  if (t.max_units_per_org !== null && (!Number.isInteger(t.max_units_per_org) || t.max_units_per_org < t.min_units_per_org)) add("max_units_per_org", "حداکثر خرید هر شرکت نباید از حداقل کمتر باشد.");
  if (rateOk(t.investor_rate) && rateOk(t.applicant_rate) && lt(t.investor_rate, t.applicant_rate) && !t.fund_services?.length) add("fund_services", "خدماتی را که صندوق در برابر درآمد خود به شرکت می‌دهد مشخص کنید؛ به سرمایه‌گذاران نشان داده می‌شود.");
  return p;
}

export const totalUnits = (t: OfferingTerms): bigint => BigInt(t.target_amount) / BigInt(t.face_value_per_unit);

/** The expected maturity if units are issued the day after the window closes. */
export const expectedMaturity = (t: OfferingTerms): IsoDate => addDays(addDays(t.subscription_close_on, 1), t.duration_days);

/** Expected investor return per unit (simple, Jalali day count — the return engine), shown before subscribing. */
export function expectedReturnPerUnit(t: OfferingTerms): Rial {
  const issue = addDays(t.subscription_close_on, 1);
  return returnPerUnit({ faceValuePerUnit: BigInt(t.face_value_per_unit), annualRate: t.investor_rate, issueDate: issue, maturityDate: addDays(issue, t.duration_days) });
}

/** The fund's income: what the company pays above the investors' principal and return, if the whole target is raised. */
export function fundIncome(t: OfferingTerms): { per_unit: Rial; total: Rial; percent: string } {
  const issue = addDays(t.subscription_close_on, 1), at = (annualRate: string) => returnPerUnit({ faceValuePerUnit: BigInt(t.face_value_per_unit), annualRate, issueDate: issue, maturityDate: addDays(issue, t.duration_days) });
  const per = at(t.applicant_rate) - at(t.investor_rate), bp = (per * 100_000n) / BigInt(t.face_value_per_unit); // thousandths of a percent
  return { per_unit: per, total: per * totalUnits(t), percent: (Number((bp + 5n) / 10n) / 100).toString() };
}

export interface TermsBlock { p: string; bold?: boolean; center?: boolean }
/**
 * «شرایط پذیره‌نویسی»: the agreement between the fund and each investor (doc 10 C26). The fund's lawyer must approve
 * the fixed sentences before real use. Published offerings keep the text they were published with.
 */
export function investorTerms(x: { code: string; title: string; company: string; fund: string; terms: OfferingTerms }): TermsBlock[] {
  const t = x.terms, i = fundIncome(t), n = (v: bigint | number) => toPersianDigits(v.toString().replace(/\B(?=(\d{3})+$)/g, "٬")), toman = (r: bigint) => `${n(r / 10n)} تومان`;
  const pct = (d: string) => `${toPersianDigits(String(Math.round(Number(d) * 1e6) / 1e4)).replace(".", "٫")} درصد`, day = (d: string) => toPersianDigits(isoToJalali(d));
  const out: TermsBlock[] = [{ p: `شرایط پذیره‌نویسی فرصت ${x.code}`, bold: true, center: true }];
  let a = 0, b = 0;
  const head = (s: string) => { b = 0; out.push({ p: `${n(++a)}. ${s}`, bold: true }); }, say = (s: string) => out.push({ p: `${n(a)}-${n(++b)}. ${s}` });
  head("طرف‌ها و موضوع");
  say(`این شرایط، توافق ${x.fund} («صندوق») با هر سرمایه‌گذاری است که در این فرصت واحد می‌خرد. موضوع آن تأمین مالی طرح «${x.title}» متعلق به ${x.company} («شرکت») است.`);
  say("قرارداد تأمین مالی با شرکت را فقط صندوق امضا می‌کند. سرمایه‌گذار قرارداد جداگانه‌ای با شرکت ندارد.");
  head("بازده و ریسک");
  say(`قیمت هر واحد ${toman(BigInt(t.face_value_per_unit))}، مدت ${n(t.duration_days)} روز از تاریخ انتشار و سود پیش‌بینی‌شده سالانه ${pct(t.investor_rate)} است. سود به صورت ساده حساب و همراه اصل، یک‌جا در سررسید پرداخت می‌شود.`);
  say("پرداخت اصل و سود به بازپرداخت شرکت و وصول تضامین آن بستگی دارد. صندوق پرداخت اصل یا سود را تضمین نمی‌کند و ممکن است تمام یا بخشی از مبلغ سرمایه‌گذاری دیر پرداخت شود یا از دست برود.");
  head("نمایندگی صندوق");
  say("سرمایه‌گذار به صندوق وکالت می‌دهد که قرارداد با شرکت را امضا و اجرا کند، بر آن نظارت کند، تضامین را بگیرد و نگه دارد، طلب را وصول کند و در صورت لزوم اقدام قانونی انجام دهد.");
  say("صندوق در این نمایندگی منافع سرمایه‌گذاران را رعایت می‌کند و در برابر کوتاهی یا تخلف خود مسئول است.");
  head("درآمد صندوق");
  if (i.per_unit > 0n) {
    say(`شرکت افزون بر سهم سرمایه‌گذاران، بابت خدمات صندوق مبلغی به صندوق می‌پردازد. اگر کل مبلغ هدف جمع شود، این مبلغ حدود ${toman(i.total)}، برابر ${toPersianDigits(i.percent).replace(".", "٫")} درصد مبلغ تأمین مالی برای کل مدت است و با مبلغ کمتر، به همان نسبت کم می‌شود.`);
    say(`خدمات صندوق به شرکت: ${(t.fund_services ?? []).map((s) => FUND_SERVICES[s]).join("؛ ")}.`);
    say("سود پیش‌بینی‌شده‌ی اعلام‌شده به سرمایه‌گذار، پس از در نظر گرفتن این درآمد است و مبلغ دیگری از آن کم نمی‌شود، مگر هزینه‌های وصول طلب طبق بند ۷-۲.");
  } else say("صندوق از این فرصت درآمدی از محل تفاوت نرخ ندارد.");
  head("پذیره‌نویسی");
  say(`پذیره‌نویسی از ${day(t.subscription_open_on)} تا ${day(t.subscription_close_on)} است. با تأیید خرید، مبلغ در کیف پول سرمایه‌گذار رزرو می‌شود و تا زمانی که پذیره‌نویسی باز است می‌توان آن را لغو کرد.`);
  say(t.under_subscription_rule === "all_or_nothing" ? "اگر کل مبلغ هدف جمع نشود، فرصت لغو می‌شود و همه‌ی مبلغ رزروشده به کیف پول سرمایه‌گذاران برمی‌گردد."
    : `اگر کل مبلغ هدف جمع نشود، تأمین مالی با مبلغ جمع‌شده انجام می‌شود${t.min_amount ? `، به شرط آنکه دست‌کم ${toman(BigInt(t.min_amount))} باشد؛ در غیر این صورت فرصت لغو و مبلغ رزروشده برگردانده می‌شود` : ""}.`);
  head("بازپرداخت");
  say("مبلغی که شرکت می‌پردازد، نخست صرف اصل و سود سرمایه‌گذاران می‌شود و درآمد صندوق پس از پرداخت کامل آن برداشت می‌شود.");
  say("سهم هر سرمایه‌گذار به نسبت واحدهای او به کیف پولش واریز می‌شود.");
  head("دیرکرد و نکول");
  say("اگر شرکت در سررسید کامل نپردازد، صندوق به سرمایه‌گذاران اطلاع می‌دهد و برای وصول طلب و تضامین اقدام می‌کند.");
  say("مبلغ وصول‌شده پس از کسر هزینه‌های مستند وصول، به نسبت واحدها میان سرمایه‌گذاران تقسیم می‌شود.");
  head("اطلاعات");
  say("صندوق نام و مبلغ سرمایه‌گذاری هر سرمایه‌گذار را می‌داند. شرکت فقط مجموع مبلغ جمع‌شده را می‌بیند. در ثبت واحدها روی بلاکچین، داده‌ی شخصی نوشته نمی‌شود.");
  say("متن این شرایط پس از انتشار فرصت تغییر نمی‌کند.");
  return out;
}

/** Whether the window is open on `today` (Tehran calendar date). */
export const windowOpen = (t: OfferingTerms, today: IsoDate) => t.subscription_open_on <= today && today <= t.subscription_close_on;

export const SUBSCRIPTION_ERROR_FA: Record<string, string> = {
  KYB_NOT_APPROVED: "احراز هویت شرکت شما تأیید یا معتبر نیست.",
  ORG_FROZEN: "حساب شرکت شما مسدود است.",
  SERIES_NOT_OPEN: "پذیره‌نویسی این فرصت باز نیست.",
  UNITS_NOT_POSITIVE: "تعداد واحد را وارد کنید.",
  BELOW_MIN_UNITS: "کمتر از حداقل خرید هر شرکت است.",
  ABOVE_MAX_UNITS: "بیشتر از حداکثر خرید هر شرکت است.",
  CAPACITY_EXCEEDED: "بیشتر از واحدهای باقی‌مانده است.",
  INSUFFICIENT_BALANCE: "موجودی کیف پول کافی نیست.",
  CONSENTS_MISSING: "شرایط فرصت و بیانیه‌ی ریسک را بپذیرید.",
  OWN_PROJECT: "شرکت طرح نمی‌تواند در فرصت خود سرمایه‌گذاری کند.",
};
