/**
 * Crowdfunding offerings (doc 09 S14–S16). A project the fund selected for crowdfunding (investment request →
 * crowdfunding application → committee) gets offering terms prepared by the tokenisation officer and published by the
 * fund manager. Every verified company except the project's own may subscribe from its wallet while the window is open.
 * Issuance (tokens), disbursement and payouts follow in the next round.
 */
import { addDays, daysBetween, parseIso, type IsoDate } from "./jalali.js";
import type { Rial } from "./money.js";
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
}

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
