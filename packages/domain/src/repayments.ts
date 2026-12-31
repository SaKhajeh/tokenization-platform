/**
 * A facility's repayment (doc 10 C15), as the contracts say:
 *  - the instalments are the rows the contract prints; without a table they are equal and the last takes the remainder;
 *  - a delay in the payment stages does not move them, and when the fund has not paid the whole facility the debt is in
 *    proportion to what was paid: fewer instalments of the same amount;
 *  - the late penalty counts from the due date on the overdue amount, daily per thousand or yearly percent.
 */
import { daysBetween, jalaliToIso, type IsoDate } from "./jalali.js";
import { addJalaliMonthsClamped, type PlanRow } from "./contracts.js";
import type { ContractRules } from "./contractTypes.js";
import type { Machine } from "./stateMachines.js";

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
/** The money the company receives by the contract. */
export const contractPrincipal = (c: Record<string, unknown>): bigint => whole(c["مبلغ تأمین هزینه‌ها (عدد)"] ?? c["مبلغ تسهیلات (عدد)"]);
/**
 * The instalments of a company financed by crowdfunding (doc 10 C26): the contract's plan counted from the day the units
 * were issued, for what was really raised. The dates printed in the contract are an estimate, since the money comes later.
 */
export function scheduleFrom(start: IsoDate, c: Record<string, unknown>, plan: readonly PlanRow[] | null, raised: bigint): Instalment[] {
  const n = (k: string) => Number(whole(c[k])), debt = contractDebt(c), principal = contractPrincipal(c) || raised;
  const count = n("تعداد اقساط") || n("تعداد"), every = n("فاصله اقساط (ماه)") || 1, first = (n("مدت عملیات (ماه)") || n("مدت پرداخت (ماه)")) + n("دوره تنفس (ماه)") || every;
  const months = plan?.length ? plan.map((r) => r.month ?? 0) : Array.from({ length: count }, (_, i) => first + i * every);
  if (debt <= 0n || !months.length || months.some((m) => m < 1)) return [];
  const full = plan?.length ? plan.map((r) => BigInt(r.amount)) : splitEqual(debt, count), total = (debt * raised) / principal;
  let left = total;
  return full.map((a, i) => { const amount = i === full.length - 1 ? left : (a * raised) / principal; left -= amount; return { due: addJalaliMonthsClamped(start, months[i]), amount }; }).filter((r) => r.amount > 0n);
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
  // the amounts printed in the table (they differ when the committee gave its own plan, doc 10 C18)
  const printed = list("مبلغ قسط (عدد)").map(whole);
  const own = printed.length === dates.length && printed.every((a) => a > 0n) && printed.reduce((a, b) => a + b, 0n) === total;
  return (own ? printed : splitEqual(total, dates.length)).map((amount, i) => ({ due: dates[i], amount }));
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
export interface LoanState { rows: LoanRow[]; total: bigint; repaid: bigint; remaining: bigint; overdue: bigint; penalty: bigint; penalty_paid: bigint; penalty_waived: bigint; outstanding: bigint; next: LoanRow | null; /** money that found nothing left to pay */ unapplied: bigint }
/** What the fund decided about a loan (doc 10 C17), from the day it took effect. `at` orders events of the same day. */
export type LoanEvent = { on: IsoDate; at?: string } & (
  | { type: "call"; pay_by: IsoDate }                 // everything unpaid falls due by this day
  | { type: "reschedule"; items: Instalment[] }       // the unpaid part of the debt gets these instalments
  | { type: "waive"; amount: bigint });               // so much of the penalty is forgiven
/**
 * Where a loan stands on `today`: the instalments, the payments and the fund's decisions replayed in order of their dates.
 * Payments go to overdue instalments first, then the penalty, then the coming ones.
 * `proRata`: the instalment-sale contract divides a late payment between the debt and the penalty in proportion.
 */
export function loanState(x: { rows: Instalment[]; payments: { on: IsoDate; at?: string; amount: bigint }[]; events?: LoanEvent[]; late: LateRule; proRata?: boolean; today: IsoDate }): LoanState {
  let cur = x.rows.map((r) => ({ due: r.due, amount: r.amount, rem: r.amount }));
  const [i, f = ""] = x.late.rate.split(".");
  const num = BigInt(i + f.padEnd(6, "0")), den = 1_000_000n * (x.late.kind === "daily" ? 1000n : 36500n);
  let rialDays = 0n, penPaid = 0n, waived = 0n, unapplied = 0n, last = cur.length ? cur.reduce((a, r) => (r.due < a ? r.due : a), cur[0].due) : x.today;
  const accrue = (to: IsoDate) => {
    if (to <= last) return;
    for (const r of cur) if (r.rem > 0n && r.due < to) rialDays += r.rem * BigInt(daysBetween(r.due > last ? r.due : last, to));
    last = to;
  };
  const penalty = () => (rialDays * num) / den - penPaid - waived;
  const settle = (amount: bigint, which: (due: IsoDate) => boolean) => {
    for (const r of cur) if (amount > 0n && r.rem > 0n && which(r.due)) { const a = r.rem < amount ? r.rem : amount; r.rem -= a; amount -= a; }
    return amount;
  };
  const pay = (on: IsoDate, amount: bigint) => {
    let left = amount;
    const late = (due: IsoDate) => due < on;
    const o = cur.reduce((a, r) => a + (late(r.due) ? r.rem : 0n), 0n), n = penalty();
    if (x.proRata && o > 0n && n > 0n && left < o + n) { const toPen = (left * n) / (o + n); penPaid += toPen; settle(left - toPen, late); return; }
    left = settle(left, late);
    const toPen = left < n ? left : n;
    penPaid += toPen;
    unapplied += settle(left - toPen, () => true);
  };
  const decide = (e: LoanEvent) => {
    if (e.type === "waive") { const n = penalty(); waived += e.amount < n ? e.amount : n; return; }
    if (e.type === "call") { cur = cur.map((r) => (r.rem > 0n && r.due > e.pay_by ? { ...r, due: e.pay_by } : r)); return; }
    let open = cur.reduce((a, r) => a + r.rem, 0n);
    // what was already paid stays as it is; the rest follows the new dates. A payment recorded later with an earlier
    // date changes what was open that day: the last instalments absorb the difference.
    const next: typeof cur = [];
    e.items.forEach((r, k) => { const a = k === e.items.length - 1 || r.amount > open ? open : r.amount; if (a > 0n) next.push({ due: r.due, amount: a, rem: a }); open -= a; });
    cur = [...cur.filter((r) => r.amount > r.rem).map((r) => ({ due: r.due, amount: r.amount - r.rem, rem: 0n })), ...next];
  };
  const steps = [
    ...x.payments.map((p) => ({ on: p.on, at: p.at ?? "", run: () => pay(p.on, p.amount) })),
    ...(x.events ?? []).map((e) => ({ on: e.on, at: e.at ?? "", run: () => decide(e) })),
  ].filter((s) => s.on <= x.today).sort((a, b) => (a.on !== b.on ? (a.on < b.on ? -1 : 1) : a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const s of steps) { accrue(s.on); s.run(); }
  accrue(x.today);
  const rows = cur.map((r, k): LoanRow => ({ seq: k + 1, due: r.due, amount: r.amount, paid: r.amount - r.rem, state: r.rem === 0n ? "paid" : r.due < x.today ? "overdue" : "due", days_late: r.rem > 0n && r.due < x.today ? daysBetween(r.due, x.today) : 0 }));
  const sum = (g: (r: LoanRow) => bigint) => rows.reduce((a, r) => a + g(r), 0n);
  const remaining = sum((r) => r.amount - r.paid), pen = penalty();
  return { rows, total: sum((r) => r.amount), repaid: sum((r) => r.paid), remaining, overdue: sum((r) => (r.state === "overdue" ? r.amount - r.paid : 0n)), penalty: pen, penalty_paid: penPaid, penalty_waived: waived, outstanding: remaining + pen, next: rows.find((r) => r.state !== "paid") ?? null, unapplied };
}

/** Whether the contract lets the fund call the whole debt for an instalment due on this day (its rule: doc 10 C17, C22). */
export const callable = (rules: ContractRules, due: IsoDate, today: IsoDate) => { const m = rules.call_after_months; return (m ? addJalaliMonthsClamped(due, m) : due) < today; };

export const LOAN_ACTIONS = ["call", "reschedule", "waive"] as const;
export type LoanActionKind = (typeof LOAN_ACTIONS)[number];
export type LoanActionStatus = "proposed" | "offered" | "done" | "rejected" | "declined" | "cancelled";
/** Proposed by one person, decided by another; new dates are then offered to the company, which accepts or declines. */
export const LOAN_ACTION: Machine<LoanActionStatus> = { proposed: ["offered", "done", "rejected", "cancelled"], offered: ["done", "declined", "cancelled"], done: [], rejected: [], declined: [], cancelled: [] };

/** A repayment that did not come through the wallet or a cheque in the register (doc 10 C19): finance records it, another person confirms. */
export const OUTSIDE_WAYS = ["facility", "transfer", "cash", "other"] as const;
export type OutsideWay = (typeof OUTSIDE_WAYS)[number];
export const OUTSIDE_WAY_FA: Record<OutsideWay, string> = { facility: "از محل تسهیلات تازه", transfer: "واریز بانکی", cash: "نقدی", other: "روش دیگر" };
export type OutsideStatus = "recorded" | "confirmed" | "rejected" | "cancelled";
export const OUTSIDE_PAYMENT: Machine<OutsideStatus> = { recorded: ["confirmed", "rejected", "cancelled"], confirmed: [], rejected: [], cancelled: [] };

/** How a repayment reached the fund, in words. */
export const paidHow = (p: { method: string; way?: OutsideWay | null; reference?: string | null; from_no?: string | null }) =>
  p.method === "wallet" ? "از کیف پول" : p.method === "cheque" ? "وصول چک" : p.method === "facility" ? `از محل تسهیلات تازه‌ی ${p.from_no ?? ""}`.trim() : `${OUTSIDE_WAY_FA[p.way!]}${p.reference ? ` (${p.reference})` : ""}`;

/** When staff must decide and tell the guarantors: when the debt may be called, and at the latest after two months. */
export const seriousMonths = (rules: ContractRules) => rules.call_after_months || 2;
export const seriouslyLate = (due: IsoDate, today: IsoDate, rules: ContractRules) => addJalaliMonthsClamped(due, seriousMonths(rules)) < today;
export const REMIND_DAYS = [7, 1];
export const LATE_NOTICE_DAYS = [1, 7, 30];
/** The reminder that fits today for an unpaid instalment, or null. */
export function noticeFor(due: IsoDate, today: IsoDate): string | null {
  if (due >= today) { const n = daysBetween(today, due); const hit = [...REMIND_DAYS].reverse().find((d) => n <= d); return hit === undefined ? null : `in${hit}`; }
  const n = daysBetween(due, today); const hit = [...LATE_NOTICE_DAYS].reverse().find((d) => n >= d); return hit === undefined ? null : `late${hit}`;
}

/**
 * What a facility holds of the credit limit (doc 10 C30): what the company still has to pay, never more than what it was
 * lent (profit is not credit), and what is approved but not paid out yet. `more`: later stages may still be paid.
 */
export function facilityHolds(x: { approved: bigint; paidOut: bigint; remaining: bigint; more: boolean }): bigint {
  const min = (a: bigint, b: bigint) => (a < b ? a : b), coming = x.more && x.approved > x.paidOut ? x.approved - x.paidOut : 0n;
  return min(x.approved, coming + min(x.paidOut, x.remaining));
}
