import { describe, expect, it } from "vitest";
import { facilityHolds, planDates, planInterval, planNumbers, planProblem, profitFirst, callable, builtinRules, textChanges, slotFor, slotAccepts, committeeFields, contractDebt, contractSchedule, scheduleFrom, lateRule, loanState, noticeFor, owedInstalments, resolveFields, seriouslyLate, splitEqual, jalaliToIso, isoToJalali } from "../src/index.js";

const rows = [{ due: "2026-01-01", amount: 1000n }, { due: "2026-02-01", amount: 1000n }, { due: "2026-03-01", amount: 1000n }];
const late = { kind: "daily" as const, rate: "1" }; // one per thousand a day

describe("the contract's instalments (doc 10 C15)", () => {
  it("equal instalments, the last one takes the remainder; the fee of a loan is part of its debt", () => {
    expect(splitEqual(100n, 3)).toEqual([33n, 33n, 34n]);
    expect(contractDebt({ "مبلغ تسهیلات (عدد)": "1000", "مبلغ کارمزد (عدد)": "40" })).toBe(1040n);
    expect(contractDebt({ "مبلغ فروش اقساطی (عدد)": "1000", "مبلغ پیش‌پرداخت (عدد)": "100" })).toBe(900n);
    expect(contractDebt({ "مبلغ جعل (عدد)": "1200", "مبلغ تسهیلات (عدد)": "1000" })).toBe(1200n);
  });
  it("what is printed in the table is what is scheduled", () => {
    const committee = { "مبلغ تسهیلات (عدد)": 1000n, "نرخ کارمزد": "4", "مبلغ کارمزد (عدد)": 40n, "تعداد اقساط": "3", "دوره تنفس (ماه)": "2", "فاصله اقساط (ماه)": "2" };
    const labels = ["مبلغ تسهیلات (عدد)", "نرخ کارمزد", "تعداد اقساط", "مبلغ قسط (عدد)", "مبلغ قسط (حروف)", "روز", "ماه", "سال"];
    expect(committeeFields(labels)).toContain("مبلغ کارمزد (عدد)");
    const f = resolveFields({ labels, system: { no: "x", date: "2026-05-01" }, fund: {}, company: {}, request: {}, committee, manual: {} });
    const values = Object.fromEntries(f.map((x) => [x.label, x.value]));
    expect(values["مبلغ قسط (حروف)"]).toEqual(["سیصد و چهل و شش", "سیصد و چهل و شش", "سیصد و چهل و هشت"]);
    const s = contractSchedule(values, committee);
    expect(s.map((x) => x.amount)).toEqual([346n, 346n, 348n]);
    expect(s.map((x) => isoToJalali(x.due).split("/")[1])).toEqual(["04", "06", "08"]);
  });
  it("a contract without a table: from its first instalment; a partnership has none", () => {
    const c = { "مبلغ جعل (عدد)": "900", "تعداد اقساط": "3", "فاصله اقساط (ماه)": "6" };
    expect(contractSchedule({ "تاریخ اولین قسط": "۱۴۰۵/۰۱/۳۱" }, c).map((x) => x.due)).toEqual(["1405/01/31", "1405/07/30", "1406/01/31"].map(jalaliToIso));
    expect(contractSchedule({}, { "سود پیش‌بینی‌شده پروژه (عدد)": "10" })).toEqual([]);
  });
  it("not everything paid out: the same instalment, fewer of them", () => {
    expect(owedInstalments(rows, 50n, 100n).map((x) => x.amount)).toEqual([1000n, 500n]);
    expect(owedInstalments(rows, 100n, 100n)).toHaveLength(3);
  });
});

describe("where a loan stands", () => {
  it("penalty from the due date on the overdue amount", () => {
    const s = loanState({ rows, payments: [], late, today: "2026-02-11" }); // 41 days on the first, 10 on the second
    expect(s).toMatchObject({ remaining: 3000n, overdue: 2000n, penalty: 51n, outstanding: 3051n });
    expect(s.rows.map((r) => [r.state, r.days_late])).toEqual([["overdue", 41], ["overdue", 10], ["due", 0]]);
    expect(loanState({ rows, payments: [], late, today: "2026-01-01" }).penalty).toBe(0n); // due today is not late
    expect(loanState({ rows, payments: [], late: { kind: "annual", rate: "36.5" }, today: "2026-01-11" }).penalty).toBe(10n);
  });
  it("a payment goes to the overdue instalments, then the penalty, then the coming ones", () => {
    const s = loanState({ rows, payments: [{ on: "2026-01-11", amount: 1510n }], late, today: "2026-01-11" });
    expect(s).toMatchObject({ penalty: 0n, penalty_paid: 10n, remaining: 1500n, overdue: 0n });
    expect(s.next).toMatchObject({ seq: 2, paid: 500n });
    // paid on time: no penalty, whatever the order the payments were recorded in
    expect(loanState({ rows, payments: [{ on: "2026-02-01", amount: 1000n }, { on: "2026-01-01", amount: 1000n }], late, today: "2026-02-20" })).toMatchObject({ penalty: 0n, overdue: 0n, remaining: 1000n });
  });
  it("the instalment sale divides a late payment in proportion", () => {
    const one = [{ due: "2026-01-01", amount: 1000n }];
    const s = loanState({ rows: one, payments: [{ on: "2026-04-11", amount: 550n }], late, proRata: true, today: "2026-04-11" }); // 100 days: 100
    expect(s).toMatchObject({ remaining: 500n, penalty: 50n });
  });
  it("rates, notices and serious delay", () => {
    expect(lateRule({ "نرخ وجه التزام روزانه": "۰٫۵" })).toEqual({ kind: "daily", rate: "0.5" });
    expect(lateRule({ "نرخ خسارت تأخیر سالانه": "12" })).toEqual({ kind: "annual", rate: "12" });
    expect(["2026-01-01", "2025-12-31", "2025-12-26", "2025-12-20", "2026-01-02", "2026-01-09", "2026-03-01"].map((d) => noticeFor("2026-01-01", d))).toEqual(["in1", "in1", "in7", null, "late1", "late7", "late30"]);
    expect(seriouslyLate("2026-01-01", "2026-02-28", builtinRules("ii"))).toBe(false);
    expect(seriouslyLate("2026-01-01", "2026-03-05", builtinRules("ii"))).toBe(true);
  });
});

describe("problem loans (doc 10 C17)", () => {
  const at = (n: number) => `2026-01-11T0${n}:00:00Z`;
  it("a called debt falls due by the given day; the penalty counts on all of it only after that day", () => {
    const events = [{ type: "call" as const, on: "2026-01-11", pay_by: "2026-01-21" }];
    expect(loanState({ rows, payments: [], events, late, today: "2026-01-21" })).toMatchObject({ overdue: 1000n, penalty: 20n, remaining: 3000n });
    expect(loanState({ rows, payments: [], events, late, today: "2026-01-31" })).toMatchObject({ overdue: 3000n, penalty: 50n }); // 30 days on one, 10 on two
    expect(loanState({ rows, payments: [], events, late, today: "2026-01-10" })).toMatchObject({ overdue: 1000n }); // not before its day
  });
  it("new dates replace what is unpaid, keep what was paid and the penalty so far", () => {
    const items = [{ due: "2026-06-01", amount: 1000n }, { due: "2026-07-01", amount: 1500n }];
    const s = loanState({ rows, payments: [{ on: "2026-01-01", amount: 500n }], events: [{ type: "reschedule", on: "2026-01-11", items }], late, today: "2026-02-20" });
    expect(s).toMatchObject({ total: 3000n, repaid: 500n, remaining: 2500n, overdue: 0n, penalty: 5n });
    expect(s.rows.map((r) => [r.due, r.amount, r.state])).toEqual([["2026-01-01", 500n, "paid"], ["2026-06-01", 1000n, "due"], ["2026-07-01", 1500n, "due"]]);
    // a cheque found later to have been collected before that day: the last instalment gives way, the total stays
    const t = loanState({ rows, payments: [{ on: "2026-01-01", amount: 500n }, { on: "2026-01-05", amount: 700n }], events: [{ type: "reschedule", on: "2026-01-11", items }], late, today: "2026-02-20" });
    expect(t).toMatchObject({ total: 3000n, repaid: 1200n - 2n, penalty_paid: 2n });
    expect(t.rows.reduce((a, r) => a + r.amount, 0n)).toBe(3000n);
  });
  it("a forgiven penalty is gone, but a debt still overdue makes a new one; events of a day keep their order", () => {
    const waive = { type: "waive" as const, on: "2026-01-11", at: at(2), amount: 10n };
    expect(loanState({ rows, payments: [], events: [waive], late, today: "2026-01-11" })).toMatchObject({ penalty: 0n, penalty_waived: 10n });
    expect(loanState({ rows, payments: [], events: [waive], late, today: "2026-01-16" }).penalty).toBe(5n);
    // paid at 1, forgiven at 2: nothing was left to forgive; the other way round the money goes further
    expect(loanState({ rows, payments: [{ on: "2026-01-11", at: at(1), amount: 1010n }], events: [waive], late, today: "2026-01-11" })).toMatchObject({ remaining: 2000n, penalty_waived: 0n });
    expect(loanState({ rows, payments: [{ on: "2026-01-11", at: at(3), amount: 1010n }], events: [waive], late, today: "2026-01-11" })).toMatchObject({ remaining: 1990n, penalty_waived: 10n });
  });
  it("when each contract lets the fund call the debt, and whose guarantors agreed in advance", () => {
    expect(["ij", "cj", "ii"].map(builtinRules).map((t) => [callable(t, "2026-01-01", "2026-01-02"), callable(t, "2026-01-01", "2026-02-05"), callable(t, "2026-01-01", "2026-03-05")])).toEqual([[false, true, true], [false, false, true], [true, true, true]]);
    expect([builtinRules("cj").guarantors_consented, builtinRules("ii").guarantors_consented]).toEqual([true, false]);
    expect(seriouslyLate("2026-01-01", "2026-02-05", builtinRules("ij"))).toBe(true);
  });
});

describe("the committee's own instalments (doc 10 C18)", () => {
  const table = ["مبلغ جعل (عدد)", "تعداد", "مبلغ قسط (عدد)", "مبلغ قسط (حروف)", "روز", "ماه", "سال", "تاریخ پایان"];
  const loan = ["مبلغ تسهیلات (عدد)", "نرخ کارمزد", "تعداد اقساط", "فاصله اقساط (ماه)", "تاریخ اولین قسط", "مدت کل (ماه)", "مبلغ قسط (عدد)", "روز", "ماه", "سال"];
  it("profit every three months, the principal with the last one", () => {
    const p = profitFirst(1000n, 100n, 3, 3);
    expect(p).toEqual([{ month: 3, amount: "33" }, { month: 6, amount: "33" }, { month: 9, amount: "1034" }]);
    expect(planInterval(p)).toBe(3);
    expect(planNumbers(table, p)).toEqual({ "تعداد": "3", "فاصله اقساط (ماه)": "3" });
    expect(planProblem(loan, p, 1100n, "2026-05-01")).toBeNull();
  });
  it("what does not fit the contract is refused", () => {
    const row = (month: number, amount = "500") => ({ month, amount });
    expect(planProblem(["مبلغ قسط (عدد)", "تعداد اقساط"], [row(1, "1000")], 1000n, "2026-05-01")).toBe("template"); // the credit line: equal instalments
    expect(planProblem(table, [row(3), row(3)], 1000n, "2026-05-01")).toBe("dates");
    expect(planProblem(table, [row(3), { due: "2027-01-01", amount: "500" }], 1000n, "2026-05-01")).toBe("dates"); // one kind of date
    expect(planProblem(table, [{ due: "2026-05-01", amount: "1000" }], 1000n, "2026-05-01")).toBe("dates");
    expect(planProblem(table, [row(1), row(2), row(9, "1")], 1001n, "2026-05-01")).toBeNull(); // the jo'ale's table takes any dates
    expect(planProblem(loan, [row(1), row(2), row(9, "1")], 1001n, "2026-05-01")).toBe("spacing");
    expect(planProblem(table, [row(1), row(2)], 1001n, "2026-05-01")).toBe("sum");
    expect(planProblem(table, [], 0n, "2026-05-01")).toBe("dates");
  });
  it.each([["months", profitFirst(1000n, 100n, 3, 2)], ["fixed dates", [{ due: "2026-09-01", amount: "70" }, { due: "2027-02-15", amount: "1030" }]]])("printed and scheduled alike: %s", (_n, plan) => {
    const committee = { "مبلغ جعل (عدد)": 1100n, "تعداد": "2" };
    const f = resolveFields({ labels: table, system: { no: "x", date: "2026-05-01" }, fund: {}, company: {}, request: {}, committee, plan, manual: {} });
    const values = Object.fromEntries(f.map((x) => [x.label, x.value]));
    expect(f.filter((x) => x.missing)).toEqual([]);
    const s = contractSchedule(values, committee);
    expect(s).toEqual(planDates("2026-05-01", plan).map((due, i) => ({ due, amount: BigInt(plan[i].amount) })));
    expect(String(values["تاریخ پایان"]).replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)))).toBe(isoToJalali(s[1].due));
  });
});

describe("a payment recorded later (doc 10 C19)", () => {
  it("counts from the day it was paid, and what finds nothing to pay is reported", () => {
    const on = (d: string, amount: bigint) => ({ on: d, amount });
    expect(loanState({ rows, payments: [on("2026-01-01", 1000n)], late, today: "2026-01-20" })).toMatchObject({ penalty: 0n, overdue: 0n, unapplied: 0n });
    expect(loanState({ rows, payments: [on("2026-01-11", 1000n)], late, today: "2026-01-20" })).toMatchObject({ penalty: 10n, overdue: 0n });
    expect(loanState({ rows, payments: [on("2026-01-01", 3005n)], late, today: "2026-01-20" })).toMatchObject({ outstanding: 0n, unapplied: 5n });
  });
});

describe("the contract library (doc 10 C22)", () => {
  it("shows what differs between two texts", () => {
    expect(textChanges(["a", "b", "c"], ["a", "b", "c"])).toEqual([]);
    expect(textChanges(["a", "b", "c", "d"], ["a", "B", "c", "x", "d"])).toEqual([{ op: "change", from: "b", to: "B" }, { op: "add", to: "x", after: "c" }]);
    expect(textChanges(["a", "b", "c"], ["c"])).toEqual([{ op: "del", from: "a" }, { op: "del", from: "b" }]);
    expect(textChanges([], ["a"])).toEqual([{ op: "add", to: "a", after: null }]);
  });
  it("a type stands only where its family is used", () => {
    expect([slotFor("ij"), slotFor("ij", true), slotFor("cj")]).toEqual(["internal", "crowd", "cj"]);
    expect([slotAccepts("internal", "iq"), slotAccepts("crowd", "iq"), slotAccepts("cj", "cq")]).toEqual([true, false, false]);
  });
  it("the rule of the type decides whether instalments may differ", () => {
    const table = ["مبلغ قسط (عدد)", "روز", "فاصله اقساط (ماه)"], rows = [{ month: 1, amount: "5" }, { month: 5, amount: "7" }, { month: 6, amount: "1" }];
    expect((["equal", "regular", "free"] as const).map((m) => planProblem(table, rows, 13n, "2026-05-01", m))).toEqual(["template", "spacing", null]);
  });
});

describe("a company financed by crowdfunding (doc 10 C26)", () => {
  const c = { "مبلغ تأمین هزینه‌ها (عدد)": "10000", "مبلغ جعل (عدد)": "17000", "تعداد اقساط": "4", "فاصله اقساط (ماه)": "3", "دوره تنفس (ماه)": "0", "مدت عملیات (ماه)": "3" };
  const plan = [3, 6, 9, 12].map((month, i) => ({ month, amount: i === 3 ? "11750" : "1750" }));
  it("its instalments count from the issue date, as the contract's own table says", () => {
    expect(scheduleFrom("2027-03-21", c, plan, 10_000n)).toEqual([{ due: "2027-06-22", amount: 1750n }, { due: "2027-09-23", amount: 1750n }, { due: "2027-12-22", amount: 1750n }, { due: "2028-03-20", amount: 11750n }]);
  });
  it("less was raised: every instalment in the same proportion, to the rial", () => {
    const r = scheduleFrom("2027-03-21", c, plan, 3_333n);
    expect(r.map((x) => x.amount)).toEqual([583n, 583n, 583n, 3917n]);
    expect(r.reduce((a, x) => a + x.amount, 0n)).toBe((17_000n * 3_333n) / 10_000n);
  });
  it("without a table: equal instalments; without a count: none, and staff enter them", () => {
    expect(scheduleFrom("2027-03-21", c, null, 10_000n).map((x) => x.amount)).toEqual([4250n, 4250n, 4250n, 4250n]);
    expect(scheduleFrom("2027-03-21", { ...c, "تعداد اقساط": "" }, null, 10_000n)).toEqual([]);
  });
});

describe("what a facility holds of the credit limit (doc 10 C30)", () => {
  const h = (approved: bigint, paidOut: bigint, remaining: bigint, more = true) => facilityHolds({ approved, paidOut, remaining, more });
  it("falls with the debt; the profit is paid before it frees anything", () => {
    expect([h(100n, 100n, 120n), h(100n, 100n, 100n), h(100n, 100n, 40n), h(100n, 100n, 0n)]).toEqual([100n, 100n, 40n, 0n]);
  });
  it("counts what is approved and still to be paid out in stages", () => {
    expect([h(100n, 60n, 72n), h(100n, 60n, 30n), h(100n, 0n, 0n)]).toEqual([100n, 70n, 100n]);
  });
  it("crowdfunding holds what was raised, not what was hoped for", () => {
    expect(h(100n, 80n, 96n, false)).toBe(80n);
  });
});
