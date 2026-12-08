import { describe, expect, it } from "vitest";
import { VP_LETTER, addJalaliMonth, canTransition, jalaliToIso, vpCanStart } from "../src/index.js";

describe("VP letters (doc 09 S28)", () => {
  it("adds one Jalali month, clamping to shorter months", () => {
    expect(addJalaliMonth(jalaliToIso("1405/09/10"))).toBe(jalaliToIso("1405/10/10"));
    expect(addJalaliMonth(jalaliToIso("1405/06/31"))).toBe(jalaliToIso("1405/07/30"));
    expect(addJalaliMonth(jalaliToIso("1405/12/15"))).toBe(jalaliToIso("1406/01/15"));
  });
  it("starts only when the path is complete and any improver is accepted", () => {
    const base = { status: "registered" as const, improver_required: false, improver_status: "none" as const, short_approved: false, limit_valid: false };
    expect(vpCanStart({ ...base, mode: "limit" })).toBe(false);
    expect(vpCanStart({ ...base, mode: "limit", limit_valid: true })).toBe(true);
    expect(vpCanStart({ ...base, mode: "specified", short_approved: true })).toBe(true);
    expect(vpCanStart({ ...base, mode: "specified", short_approved: true, improver_required: true, improver_status: "submitted" })).toBe(false);
    expect(vpCanStart({ ...base, mode: "specified", short_approved: true, improver_required: true, improver_status: "accepted" })).toBe(true);
    expect(canTransition(VP_LETTER, "started", "rejected")).toBe(false);
  });
});
