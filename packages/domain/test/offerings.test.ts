import { describe, expect, it } from "vitest";
import { expectedMaturity, expectedReturnPerUnit, totalUnits, validateOfferingTerms, windowOpen, type OfferingTerms, fundIncome, investorTerms } from "../src/offerings.js";
import { SERIES, canTransition } from "../src/stateMachines.js";

const T: OfferingTerms = {
  face_value_per_unit: "10000000", target_amount: "50000000000", min_amount: null, under_subscription_rule: "all_or_nothing",
  investor_rate: "0.24", applicant_rate: "0.27", duration_days: 365, subscription_open_on: "2026-12-10", subscription_close_on: "2027-01-09",
  close_on_target: true, min_units_per_org: 10, max_units_per_org: 2000, fund_services: ["assessment"],
};

describe("what investors are told (doc 10 C26)", () => {
  const t = { face_value_per_unit: "10000000", target_amount: "20000000000", min_amount: null, under_subscription_rule: "all_or_nothing" as const, investor_rate: "0.24", applicant_rate: "0.27", duration_days: 365,
    subscription_open_on: "2026-12-28", subscription_close_on: "2027-01-20", close_on_target: true, min_units_per_org: 1, max_units_per_org: null, fund_services: ["assessment" as const], repayment_order: "investors_first" as const };
  it("the fund's income is the difference between the two rates, in rials and percent", () => {
    const i = fundIncome(t);
    expect(i.total).toBe(i.per_unit * 2000n);
    expect(Number(i.percent)).toBeCloseTo(Number(i.per_unit) / 1e5, 1);
    expect(Math.abs(Number(i.percent) - 3)).toBeLessThan(0.02);
    expect(fundIncome({ ...t, applicant_rate: "0.24" })).toEqual({ per_unit: 0n, total: 0n, percent: "0" });
  });
  it("an income needs its services named", () => {
    expect(validateOfferingTerms(t)).toEqual([]);
    expect(validateOfferingTerms({ ...t, fund_services: [] }).map((x) => x.field)).toEqual(["fund_services"]);
    expect(validateOfferingTerms({ ...t, applicant_rate: "0.24", fund_services: undefined })).toEqual([]);
  });
  it("the investors' text states the income, the services, no guarantee, and who is paid first", () => {
    const text = (o = {}) => investorTerms({ code: "TP1405-001", title: "حسگر", company: "شرکت الف", fund: "صندوق ب", terms: { ...t, ...o } }).map((b) => b.p).join("\n");
    for (const s of ["بابت خدمات صندوق", "ارزیابی اعتباری شرکت", "درصد مبلغ تأمین مالی", "تضمین نمی‌کند", "وکالت می‌دهد", "نخست صرف اصل و سود سرمایه‌گذاران", "اگر کل مبلغ هدف جمع نشود، فرصت لغو"]) expect(text()).toContain(s);
    expect(text()).toMatch(/۷-۲\. مبلغ وصول‌شده پس از کسر/); // the clause the income article points to
    expect(text()).not.toMatch(/undefined|NaN|[0-9]\.[0-9]/);
    expect(text({ under_subscription_rule: "keep_raised", min_amount: "10000000000" })).toContain("دست‌کم ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان");
  });
});

describe("offering terms (doc 09 S15)", () => {
  it("accepts good terms and counts units", () => {
    expect(validateOfferingTerms(T, 50000000000n, "2026-12-08")).toEqual([]);
    expect(totalUnits(T)).toBe(5000n);
    expect(expectedMaturity(T)).toBe("2028-01-10");
  });
  it("reports every problem", () => {
    const bad = { ...T, target_amount: "50000000001", applicant_rate: "0.2", duration_days: 10, subscription_close_on: "2027-06-01", min_units_per_org: 0, min_amount: "1" };
    const f = validateOfferingTerms(bad, 40000000000n).map((x) => x.field);
    expect(f).toEqual(expect.arrayContaining(["target_amount", "applicant_rate", "duration_days", "subscription_close_on", "min_units_per_org", "min_amount"]));
  });
  it("keep_raised needs a sensible minimum", () => {
    expect(validateOfferingTerms({ ...T, under_subscription_rule: "keep_raised", min_amount: "20000000000" })).toEqual([]);
    expect(validateOfferingTerms({ ...T, under_subscription_rule: "keep_raised", min_amount: "60000000000" }).map((x) => x.field)).toEqual(["min_amount"]);
  });
  it("estimates the return with the Jalali day count and knows the window", () => {
    const r = expectedReturnPerUnit(T);
    expect(r > 2390000n && r < 2410000n).toBe(true); // ≈ 24% of 10m rials for a year
    expect(windowOpen(T, "2026-12-10")).toBe(true);
    expect(windowOpen(T, "2027-01-10")).toBe(false);
  });
  it("series: published straight from signed terms; an open offering can be withdrawn", () => {
    expect(canTransition(SERIES, "terms_signed", "subscription_open")).toBe(true);
    expect(canTransition(SERIES, "subscription_open", "cancelled")).toBe(true);
    expect(canTransition(SERIES, "draft", "subscription_open")).toBe(false);
  });
});
