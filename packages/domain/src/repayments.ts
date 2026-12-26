/**
 * A facility's repayment (doc 10 C15), as the contracts say:
 *  - instalments are equal, on the contract's dates; the last one takes what is left of the total;
 *  - a delay in the payment stages does not move them, and when the fund has not paid the whole facility the debt is in
 *    proportion to what was paid: fewer instalments of the same amount;
 *  - the late penalty counts from the due date on the overdue amount, daily per thousand or yearly percent.
 */
import { daysBetween, jalaliToIso, type IsoDate } from "./jalali.js";
import { addJalaliMonthsClamped } from "./contracts.js";

export interface Instalment { due: IsoDate; amount: bigint }
export interface LateRule { kind: "daily" | "annual"; rate: string }
type Values = Record<string, string | string[]>;

const latin = (s: string) => s.replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)));
const whole = (v: unknown): bigint => { const s = latin(String(v ?? "")).replace(/\D/g, ""); return s ? BigInt(s) : 0n; };
export const LOAN_FEE = "مبلغ کارمزد (عدد)";

/** What the company owes in all, by the contract: the price left of an instalment sale, the jo'ale, or the loan with its fee. */
export function contractDebt(c: Record<string, unknown>): bigint {
  if (c["مبلغ فروش اقساطی (عدد)"] !== undefined) return whole(c["مبلغ فروش اقساطی (عدد)"]) - whole(c["مبلغ پیش‌پرداخت (عدد)"]);
  return c["مبلغ جعل (عدد)"] !== undefined ? whole(c["مبلغ جعل (عدد)"]) : whole(c["مبلغ تسهیلات (عدد)"]) + whole(c[LOAN_FEE]);
}
/** Equal instalments; the last one takes the remainder. */
export function splitEqual(total: bigint, count: number): bigint[] {
  if (count < 1) return [];
  const each = total / BigInt(count);
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? total - each * BigInt(count - 1) : each));
}

/** The instalments of a signed contract, read from the values frozen in it; empty when the contract has none (partnership). */
export function contractSchedule(values: Values, committee: Record<string, unknown>): Instalment[] {
  const list = (k: string) => (Array.isArray(values[k]) ? (values[k] as string[]) : []).map((x) => latin(x).trim());
  const y = list("سال"), m = list("ماه"), d = list("روز");
  let dates: IsoDate[] = [];
  if (y.length && y.length === m.length && y.length === d.length) dates = y.map((_, i) => `${y[i]}/${m[i].padStart(2, "0")}/${d[i].padStart(2, "0")}`).map((j) => (/^\d{4}\/\d{2}\/\d{2}$/.test(j) ? jalaliToIso(j) : ""));
  else {
    const first = latin(String(values["تاریخ اولین قسط"] ?? "")).trim();
    const count = Number(whole(committee["تعداد اقساط"] ?? committee["تعداد"])), every = Number(whole(committee["فاصله اقساط (ماه)"])) || 1;
    if (/^\d{4}\/\d{2}\/\d{2}$/.test(first)) dates = Array.from({ length: count }, (_, i) => addJalaliMonthsClamped(jalaliToIso(first), i * every));
  }
  if (!dates.length || dates.some((x) => !x)) return [];
  const total = contractDebt(committee);
  if (total <= 0n) return [];
  return splitEqual(total, dates.length).map((amount, i) => ({ due: dates[i], amount }));
}
export function lateRule(c: Record<string, unknown>): LateRule {
  const r = (k: string) => latin(String(c[k] ?? "")).replace("٫", ".").trim();
  const ok = (x: string) => /^\d{1,3}(\.\d{1,6})?$/.test(x);
  if (ok(r("نرخ وجه التزام روزانه"))) return { kind: "daily", rate: r("نرخ وجه التزام روزانه") };
  return { kind: "annual", rate: ok(r("نرخ خسارت تأخیر سالانه")) ? r("نرخ خسارت تأخیر سالانه") : "0" };
}

/** The instalments owed for what was really paid out: the same amounts, fewer of them (the last one may be smaller). */
export function owedInstalments(rows: Instalment[], paidOut: bigint, approved: bigint): Instalment[] {
  const total = rows.reduce((a, r) => a + r.amount, 0n);
  let left = approved > 0n && paidOut < approved ? (total * paidOut) / approved : total;
  const out: Instalment[] = [];
  for (const r of rows) {
    if (left <= 0n) break;
    const amount = r.amount < left ? r.amount : left;
    out.push({ due: r.due, amount }); left -= amount;
  }
  return out;
}

export interface LoanRow { seq: number; due: IsoDate; amount: bigint; paid: bigint; state: "paid" | "overdue" | "due"; days_late: number }
export interface LoanState { rows: LoanRow[]; total: bigint; repaid: bigint; remaining: bigint; overdue: bigint; penalty: bigint; penalty_paid: bigint; outstanding: bigint; next: LoanRow | null }
/**
 * Where a loan stands on `today`. Payments go to overdue instalments first, then the penalty, then the coming ones.
 * `proRata`: the instalment-sale contract divides a late payment between the debt and the penalty in proportion.
 */
export function loanState(x: { rows: Instalment[]; payments: { on: IsoDate; amount: bigint }[]; late: LateRule; proRata?: boolean; today: IsoDate }): LoanState {
  const rem = x.rows.map((r) => r.amount);
  const [i, f = ""] = x.late.rate.split(".");
  const num = BigInt(i + f.padEnd(6, "0")), den = 1_000_000n * (x.late.kind === "daily" ? 1000n : 36500n);
  let rialDays = 0n, penPaid = 0n, last = x.rows.length ? x.rows.reduce((a, r) => (r.due < a ? r.due : a), x.rows[0].due) : x.today;
  const accrue = (to: IsoDate) => {
    if (to <= last) return;
    x.rows.forEach((r, k) => { if (rem[k] > 0n && r.due < to) rialDays += rem[k] * BigInt(daysBetween(r.due > last ? r.due : last, to)); });
    last = to;
  };
  const penalty = () => (rialDays * num) / den - penPaid;
  const settle = (amount: bigint, which: (due: IsoDate) => boolean) => {
    x.rows.forEach((r, k) => { if (amount > 0n && rem[k] > 0n && which(r.due)) { const a = rem[k] < amount ? rem[k] : amount; rem[k] -= a; amount -= a; } });
    return amount;
  };
  for (const p of [...x.payments].filter((q) => q.on <= x.today).sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))) {
    accrue(p.on);
    let left = p.amount;
    const late = (due: IsoDate) => due < p.on;
    const o = x.rows.reduce((a, r, k) => a + (late(r.due) ? rem[k] : 0n), 0n), n = penalty();
    if (x.proRata && o > 0n && n > 0n && left < o + n) { const toPen = (left * n) / (o + n); penPaid += toPen; settle(left - toPen, late); continue; }
    left = settle(left, late);
    const toPen = left < n ? left : n;
    penPaid += toPen;
    settle(left - toPen, () => true);
  }
  accrue(x.today);
  const rows = x.rows.map((r, k): LoanRow => ({ seq: k + 1, due: r.due, amount: r.amount, paid: r.amount - rem[k], state: rem[k] === 0n ? "paid" : r.due < x.today ? "overdue" : "due", days_late: rem[k] > 0n && r.due < x.today ? daysBetween(r.due, x.today) : 0 }));
  const sum = (g: (r: LoanRow) => bigint) => rows.reduce((a, r) => a + g(r), 0n);
  const remaining = rem.reduce((a, b) => a + b, 0n), pen = penalty();
  return { rows, total: sum((r) => r.amount), repaid: sum((r) => r.paid), remaining, overdue: sum((r) => (r.state === "overdue" ? r.amount - r.paid : 0n)), penalty: pen, penalty_paid: penPaid, outstanding: remaining + pen, next: rows.find((r) => r.state !== "paid") ?? null };
}
/** More than two months late: the contracts let the fund call the whole debt and require it to tell the guarantors. */
export const seriouslyLate = (due: IsoDate, today: IsoDate) => addJalaliMonthsClamped(due, 2) < today;
export const REMIND_DAYS = [7, 1];
export const LATE_NOTICE_DAYS = [1, 7, 30];
/** The reminder that fits today for an unpaid instalment, or null. */
export function noticeFor(due: IsoDate, today: IsoDate): string | null {
  if (due >= today) { const n = daysBetween(today, due); const hit = [...REMIND_DAYS].reverse().find((d) => n <= d); return hit === undefined ? null : `in${hit}`; }
  const n = daysBetween(due, today); const hit = [...LATE_NOTICE_DAYS].reverse().find((d) => n >= d); return hit === undefined ? null : `late${hit}`;
}
