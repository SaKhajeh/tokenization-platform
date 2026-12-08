import { describe, expect, it } from "vitest";
import { expectedMaturity, expectedReturnPerUnit, totalUnits, validateOfferingTerms, windowOpen, type OfferingTerms } from "../src/offerings.js";
import { SERIES, canTransition } from "../src/stateMachines.js";

const T: OfferingTerms = {
  face_value_per_unit: "10000000", target_amount: "50000000000", min_amount: null, under_subscription_rule: "all_or_nothing",
  investor_rate: "0.24", applicant_rate: "0.27", duration_days: 365, subscription_open_on: "2026-12-10", subscription_close_on: "2027-01-09",
  close_on_target: true, min_units_per_org: 10, max_units_per_org: 2000,
};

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
