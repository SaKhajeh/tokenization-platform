import { describe, expect, it } from "vitest";
import { CONSULTATION, canTransition, dayOff, jalaliToIso, persianWeekday } from "../src/index.js";

describe("consultation calendar (doc 09 S27)", () => {
  const today = jalaliToIso("1405/09/17"); // a Tuesday
  it("knows the Persian week", () => {
    expect(persianWeekday(today)).toBe(3); // سه‌شنبه
    expect(persianWeekday(jalaliToIso("1405/09/19"))).toBe(5); // پنجشنبه
  });
  it("closes past days, Thursdays, Fridays, holidays and days beyond the window", () => {
    const hol = new Set([jalaliToIso("1405/10/01")]);
    expect(dayOff(today, today, hol)).toBe("past");
    expect(dayOff(jalaliToIso("1405/09/18"), today, hol)).toBeNull();
    expect(dayOff(jalaliToIso("1405/09/19"), today, hol)).toBe("weekend");
    expect(dayOff(jalaliToIso("1405/09/20"), today, hol)).toBe("weekend");
    expect(dayOff(jalaliToIso("1405/10/01"), today, hol)).toBe("holiday");
    expect(dayOff(jalaliToIso("1405/12/01"), today, hol)).toBe("too_far");
  });
  it("moves requested → confirmed → done; nothing after the end", () => {
    expect(canTransition(CONSULTATION, "requested", "confirmed")).toBe(true);
    expect(canTransition(CONSULTATION, "confirmed", "no_show")).toBe(true);
    expect(canTransition(CONSULTATION, "done", "cancelled")).toBe(false);
  });
});
