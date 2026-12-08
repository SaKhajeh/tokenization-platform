/**
 * Letters of the Vice Presidency for Science and Technology (doc 09 S28). The Vice Presidency introduces a company to
 * the fund for a service and an amount; the fund acts as the agent and takes only its service fee. The fund's expert
 * registers the letter against the company's national ID (the company never uploads it).
 *
 * - mode "limit": the company goes through the credit case and the limit as usual.
 * - mode "specified": the collateral is stated in the letter; only the short case (nine documents, signed by the
 *   directors — OTP now, the Jibit signature later, D5) is needed; no limit check and no deduction from a limit.
 * - A credit improver may be required: one Jalali month from the limit's result ("limit") or from sending the short
 *   case ("specified"). If none is named in time the letter is rejected and the fund tells the Vice Presidency.
 */
import type { Machine } from "./stateMachines.js";
import { isoToJalali, jalaliToIso, type IsoDate } from "./jalali.js";

export type VpMode = "limit" | "specified";
export type VpStatus = "registered" | "short_review" | "short_returned" | "started" | "rejected" | "cancelled";
export const VP_LETTER: Machine<VpStatus> = {
  registered: ["short_review", "started", "rejected", "cancelled"],
  short_review: ["registered", "short_returned", "rejected", "cancelled"],
  short_returned: ["short_review", "rejected", "cancelled"],
  started: [], rejected: [], cancelled: [],
};
export const VP_STATUS_FA: Record<VpStatus, string> = {
  registered: "فرایند در جریان", short_review: "پرونده‌ی کوتاه در بررسی", short_returned: "پرونده‌ی کوتاه — رفع نقص",
  started: "درخواست آغاز شد", rejected: "رد شد", cancelled: "لغو شد",
};

/** The short case (folder «مدارک تشکیل پرونده (معاونت)»): key, title, group. */
export const VP_DOCS: [string, string, string][] = [
  ["articles", "اساسنامه و آگهی تأسیس", "ثبتی و حقوقی"],
  ["gazette", "آخرین روزنامه‌ی تغییرات اعضای هیئت‌مدیره و تغییر نشانی", "ثبتی و حقوقی"],
  ["ids", "شناسنامه (همه‌ی صفحات) و کارت ملی (پشت و رو) مدیرعامل و اعضای هیئت‌مدیره", "ثبتی و حقوقی"],
  ["credit", "گزارش رفتار اعتباری (اعتباریتو یا آیس) برای شرکت و همه‌ی اعضا", "ثبتی و حقوقی"],
  ["sana", "گواهی ثنا برای شرکت و اعضای هیئت‌مدیره", "ثبتی و حقوقی"],
  ["statements", "اظهارنامه یا صورت مالی حسابرسی‌شده‌ی سه سال اخیر", "مالی"],
  ["insurance", "آخرین لیست بیمه‌شدگان", "مالی"],
  ["trial", "تراز آزمایشی در سطح کل، معین و تفصیلی", "مالی"],
  ["account", "نامه‌ی معرفی حساب", "حساب"],
];
export const IMPROVER_KINDS: [string, string][] = [["bank", "بانک"], ["insurance", "شرکت بیمه"], ["gfund", "صندوق ضمانت یا پژوهش و فناوری دیگر"], ["company", "شرکت"], ["person", "شخص حقیقی"]];
export type ImproverStatus = "none" | "submitted" | "accepted" | "returned";

/** The same day one Jalali month later (the last day of the month when it is shorter). */
export function addJalaliMonth(d: IsoDate): IsoDate {
  const [y, m, day] = isoToJalali(d).split("/").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  for (let dd = day; dd >= 28; dd--) {
    try { return jalaliToIso(`${ny}/${String(nm).padStart(2, "0")}/${String(dd).padStart(2, "0")}`); } catch { /* shorter month */ }
  }
  return jalaliToIso(`${ny}/${String(nm).padStart(2, "0")}/${String(day).padStart(2, "0")}`);
}

/** May the company start the service request the letter introduces? */
export function vpCanStart(v: { status: VpStatus; mode: VpMode; improver_required: boolean; improver_status: ImproverStatus; short_approved: boolean; limit_valid: boolean }): boolean {
  if (v.status !== "registered") return false;
  if (v.improver_required && v.improver_status !== "accepted") return false;
  return v.mode === "specified" ? v.short_approved : v.limit_valid;
}
