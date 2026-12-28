import { describe, expect, it } from "vitest";
import { ADDENDUM, addendumText, transition } from "../src/index.js";

const base = { seq: 1, date: "2026-12-28", fund: "صندوق نمونه", company: "شرکت نمونه", contract: { no: "CT-1405-00001", title: "جعاله", signed_on: "2026-06-01" }, clauses: [], items: null, valid_to: null };
const flat = (b: ReturnType<typeof addendumText>) => b.map((x) => ("table" in x ? x.table.flat().join(" | ") : x.p)).join("\n");

describe("addendum (doc 10 C25)", () => {
  it("quotes the clause it changes, and says the rest stays", () => {
    const t = flat(addendumText({ ...base, clauses: [{ op: "replace", i: 3, was: "متن پیشین", text: "متن تازه" }, { op: "remove", i: 5, was: "بند حذف‌شده" }, { op: "add", text: "بند افزوده" }] }));
    for (const s of ["CT-1405-00001", "ماده‌ی ۱ — تغییر بند", "متن پیشین", "متن تازه", "ماده‌ی ۲ — حذف بند", "بند حذف‌شده", "ماده‌ی ۳ — افزودن بند", "بند افزوده", "ماده‌ی ۴ — سایر شرایط", "بدون تغییر به قوت خود باقی است"]) expect(t).toContain(s);
    expect(t).not.toContain("زمان‌بندی تازه");
  });
  it("prints the instalments and their total in rials, and the new term", () => {
    const b = addendumText({ ...base, items: [{ due: "2027-03-21", amount: "1500000000" }, { due: "2027-06-22", amount: "500000001" }], valid_to: "2027-12-21" });
    const t = flat(b);
    expect(t).toContain("۲٬۰۰۰٬۰۰۰٬۰۰۱ ریال");
    expect((b.find((x) => "table" in x) as { table: string[][] }).table).toHaveLength(3);
    expect(t).toContain("تمدید می‌شود");
  });
  it("is in force only after the company signed; a declined one is closed", () => {
    expect(() => transition("a", ADDENDUM, "published", "final")).toThrow();
    expect(() => transition("a", ADDENDUM, "draft", "published")).toThrow();
    expect(ADDENDUM.declined).toEqual([]);
    expect(transition("a", ADDENDUM, "signed", "final")).toBeDefined(); // no signing in person
    for (const [x, y] of [["signed", "slot_pick"], ["slot_pick", "signed"], ["slot_pick", "in_person"], ["in_person", "final"]] as const) expect(transition("a", ADDENDUM, x, y)).toBeDefined();
    expect(() => transition("a", ADDENDUM, "slot_pick", "final")).toThrow();
  });
});
