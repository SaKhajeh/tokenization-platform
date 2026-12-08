/**
 * Consultation (doc 09 S27): a company books a meeting with the fund's experts on the Solar Hijri calendar. Thursdays,
 * Fridays and official holidays are closed; the first bookable day is tomorrow; one booking per slot; the fund confirms.
 */
import type { Machine } from "./stateMachines.js";
import { addDays, isoToUtcDate, type IsoDate } from "./jalali.js";

export const CONSULT_SLOTS = [["09", "۹ تا ۱۰"], ["10", "۱۰ تا ۱۱"], ["11", "۱۱ تا ۱۲"], ["14", "۱۴ تا ۱۵"], ["15", "۱۵ تا ۱۶"]] as const;
export type ConsultSlot = (typeof CONSULT_SLOTS)[number][0];
export const SLOT_FA = Object.fromEntries(CONSULT_SLOTS) as Record<ConsultSlot, string>;
export const CONSULT_MODES = [["phone", "تماس تلفنی"], ["online", "جلسه‌ی آنلاین"], ["office", "حضوری در صندوق"]] as const;
export type ConsultMode = (typeof CONSULT_MODES)[number][0];
export const CONSULT_TOPICS = [["services", "انتخاب و درخواست خدمت"], ["case", "پرونده‌ی اعتباری و مدارک"], ["investment", "سرمایه‌گذاری و مشارکت"], ["other", "سایر"]] as const;
export type ConsultTopic = (typeof CONSULT_TOPICS)[number][0];

/** How far ahead a company may book. */
export const BOOKING_WINDOW_DAYS = 60;

export type ConsultationStatus = "requested" | "confirmed" | "done" | "no_show" | "cancelled";
export const CONSULTATION: Machine<ConsultationStatus> = {
  requested: ["confirmed", "cancelled"],
  confirmed: ["done", "no_show", "cancelled"],
  done: [], no_show: [], cancelled: [],
};

/** 0 = Saturday … 6 = Friday (the Persian week). */
export function persianWeekday(d: IsoDate): number {
  return (isoToUtcDate(d).getUTCDay() + 1) % 7;
}
export const WEEKDAY_FA = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];

export type DayOff = "past" | "weekend" | "holiday" | "too_far" | null;
/** Why a day cannot be booked, or null. Thursday and Friday are closed; booking starts tomorrow. */
export function dayOff(d: IsoDate, today: IsoDate, holidays: ReadonlySet<string>): DayOff {
  if (d <= today) return "past";
  if (d > addDays(today, BOOKING_WINDOW_DAYS)) return "too_far";
  if (persianWeekday(d) >= 5) return "weekend";
  if (holidays.has(d)) return "holiday";
  return null;
}
