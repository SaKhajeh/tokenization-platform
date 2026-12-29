import { describe, expect, it } from "vitest";
import {
  CONTRACT, FRAMEWORK, SERVICE_PAYOUT, GUARANTEE, CHEQUE, SERVICE_REQUEST, transition, allowedTemplates, chequeDueOk, classifyField, committeeFields,
  debtPrice, defaultTemplate, familyOf, frameworkFits, guaranteeCost, instalmentDates, isFacility, isoToJalali, letterCapacity, numberWords, resolveFields,
  validateSlots, withDefaultRates, DEFAULT_SERVICE_RATES, SERVICES, validateRates, LIVE_UNTIL_CONTRACT,
} from "../src/index.js";

describe("families and services (doc 10 C1)", () => {
  it("adds internal and debt; only the seven routes are the credit line", () => {
    expect(SERVICES).toEqual(expect.arrayContaining(["internal", "debt", "guarantee", "prototype"]));
    expect(isFacility("growth")).toBe(true);
    expect(isFacility("internal")).toBe(false);
    expect(isFacility("debt")).toBe(false);
    expect(familyOf("prototype")).toBe("credit_line");
    expect(familyOf("internal")).toBe("internal");
    expect(familyOf("growth", true)).toBe("vp");
  });
  it("rates stored before the new services take their defaults", () => {
    const old = { version: 3, bps: { prototype: 500, preindustrial: 2000, industrial: 2000, growth: 2000, contract: 2000, leasing: 2000, istisna: 2000, guarantee: 200 } as any };
    const r = withDefaultRates(old);
    expect(r.bps.prototype).toBe(500);
    expect(r.bps.debt).toBe(DEFAULT_SERVICE_RATES.bps.debt);
    expect(validateRates(r.bps)).toEqual([]);
  });
  it("debt purchase and internal facilities draw on the facility ceiling; debt always at the cheque class", () => {
    const l = { available: "100", ceilings: { guarantee: { cheque: "300" }, facility: { cheque: "80", mortgage_1: "200" } } };
    expect(letterCapacity("debt", ["property"], l)).toBe(80n);
    expect(letterCapacity("internal", ["property"], l)).toBe(200n);
    expect(letterCapacity("guarantee", ["cheque"], l)).toBe(100n);
  });
  it("the contract tail follows the committee; old requests keep commitments → contract", () => {
    expect(() => transition("sr", SERVICE_REQUEST, "committee", "contract_draft")).not.toThrow();
    expect(() => transition("sr", SERVICE_REQUEST, "commitments", "contract")).not.toThrow();
    expect(() => transition("sr", SERVICE_REQUEST, "contract_review", "signing")).not.toThrow();
    expect(() => transition("sr", SERVICE_REQUEST, "signing", "in_person")).toThrow(); // slots come first
    expect(() => transition("sr", SERVICE_REQUEST, "letter", "debt_scoring")).not.toThrow();
    expect(() => transition("sr", SERVICE_REQUEST, "cheque_review", "cheques")).not.toThrow();
    expect(LIVE_UNTIL_CONTRACT("cheques")).toBe(true);
    expect(LIVE_UNTIL_CONTRACT("signing")).toBe(false);
  });
});

describe("templates (doc 10 C1, C5)", () => {
  it("credit line is jo'ale except prototyping; VP by letter; internal defaults to jo'ale", () => {
    expect(defaultTemplate({ service: "growth" })).toBe("cj");
    expect(defaultTemplate({ service: "prototype" })).toBe("cq");
    expect(defaultTemplate({ service: "growth", vp: { contract_type: "qard", with_guarantor: false } })).toBe("vqn");
    expect(defaultTemplate({ service: "internal" })).toBe("ij");
    expect(defaultTemplate({ service: "guarantee", multiple: true })).toBe("gm");
    expect(defaultTemplate({ service: "crowdfunding" })).toBe("ij");
    expect(allowedTemplates("internal", false)).toEqual(["ij", "ip", "ii", "iq"]);
    expect(allowedTemplates("industrial", false, "industrial")).toEqual(["cj"]);
  });
  it("classifies fields by name", () => {
    expect(classifyField("شماره قرارداد")).toBe("system");
    expect(classifyField("نام صندوق")).toBe("fund");
    expect(classifyField("نام داور")).toBe("fund");
    expect(classifyField("نام شرکت")).toBe("company");
    expect(classifyField("شماره روزنامه رسمی")).toBe("company");
    expect(classifyField("نام ضامن 2")).toBe("party");
    expect(classifyField("نام ضامن حقوقی")).toBe("party");
    expect(classifyField("مبلغ جعل (عدد)")).toBe("committee");
    expect(classifyField("مبلغ جعل (حروف)")).toBe("calc");
    expect(classifyField("مدت کل (ماه)")).toBe("calc");
    expect(classifyField("روز")).toBe("rows");
    expect(classifyField("عنوان طرح")).toBe("request");
    expect(committeeFields(["نام شرکت", "تعداد اقساط", "مبلغ جعل (عدد)", "مبلغ جعل (حروف)"])).toEqual(["تعداد اقساط", "مبلغ جعل (عدد)"]);
  });
});

describe("values (doc 10 C7)", () => {
  it("writes numbers in Persian words", () => {
    expect(numberWords(0)).toBe("صفر");
    expect(numberWords(21)).toBe("بیست و یک");
    expect(numberWords(37_200_000_000n)).toBe("سی و هفت میلیارد و دویست میلیون");
    expect(numberWords(1_005)).toBe("یک هزار و پنج");
  });
  it("resolves a jo'ale: committee locked, words and instalments calculated, guarantors missing until typed", () => {
    const labels = ["شماره قرارداد", "نام صندوق", "نام شرکت", "مبلغ جعل (عدد)", "مبلغ جعل (حروف)", "تعداد اقساط", "فاصله اقساط (ماه)", "مدت عملیات (ماه)", "دوره تنفس (ماه)", "مبلغ قسط (عدد)", "روز", "ماه", "سال", "نام ضامن 1", "تاریخ امضا"];
    const base = {
      labels, system: { no: "CT-1405-00001", date: "2026-12-21" }, fund: { "نام صندوق": "صندوق نمونه" }, company: { "نام شرکت": "فناوران" }, request: { title: "خط تولید" },
      committee: { "مبلغ جعل (عدد)": 37_200_000_000n, "تعداد اقساط": "۶", "فاصله اقساط (ماه)": "2", "مدت عملیات (ماه)": "6", "دوره تنفس (ماه)": "6" }, manual: {},
    };
    const f = Object.fromEntries(resolveFields(base).map((x) => [x.label, x]));
    expect(f["مبلغ جعل (حروف)"].value).toBe("سی و هفت میلیارد و دویست میلیون");
    expect(f["مبلغ قسط (عدد)"].value).toBe("۶,۲۰۰,۰۰۰,۰۰۰".replace(/,/g, "٬").replace(/٬/g, (f["مبلغ قسط (عدد)"].value as string).includes(",") ? "," : "٬"));
    expect((f["روز"].value as string[]).length).toBe(6);
    expect(f["نام ضامن 1"].missing).toBe(true);
    expect(f["نام ضامن 1"].editable).toBe(true);
    expect(f["مبلغ جعل (عدد)"].editable).toBe(false);
    expect(f["تاریخ امضا"].missing).toBe(false);
    // what the staff type fills the party fields; it cannot overwrite the committee's numbers
    const g = Object.fromEntries(resolveFields({ ...base, manual: { "نام ضامن 1": "ضامن نمونه", "مبلغ جعل (عدد)": "1" } }).map((x) => [x.label, x]));
    expect(g["نام ضامن 1"].value).toBe("ضامن نمونه");
    expect(g["مبلغ جعل (حروف)"].value).toBe("سی و هفت میلیارد و دویست میلیون");
  });
  it("instalments every two months after operations and grace", () => {
    const d = instalmentDates("2026-12-21", { operationsMonths: 6, graceMonths: 6, count: 3, everyMonths: 2 });
    expect(d.map(isoToJalali)).toEqual(["1406/10/10", "1406/12/10", "1407/02/10"]);
  });
});

describe("debt purchase and guarantees (doc 10 C9, C11)", () => {
  it("prices a cheque with the demo's example", () => {
    const { discount, price } = debtPrice(4_500_000_000n, 300, 45); // 450m toman, 3% monthly, 45 days
    expect(discount).toBe(202_500_000n);
    expect(price).toBe(4_297_500_000n);
  });
  it("cheques fall due after today and within the months", () => {
    expect(chequeDueOk("2027-02-01", "2026-12-21", 6)).toBe(true);
    expect(chequeDueOk("2026-12-21", "2026-12-21", 6)).toBe(false);
    expect(chequeDueOk("2027-08-01", "2026-12-21", 6)).toBe(false);
  });
  it("guarantee: 10% deposit and the annual fee by months, or 20% instead of the fee", () => {
    expect(guaranteeCost(5_000_000_000n, { depositPct: 10, altDepositPct: 20, feeBps: 200, days: 180, alternative: false })).toEqual({ deposit: 500_000_000n, fee: 50_000_000n, months: 6 });
    expect(guaranteeCost(5_000_000_000n, { depositPct: 10, altDepositPct: 20, feeBps: 200, days: 180, alternative: true })).toEqual({ deposit: 1_000_000_000n, fee: 0n, months: 6 });
  });
  it("a multiple-use contract's drawdown fits its ceiling and the limit", () => {
    expect(frameworkFits({ ceiling: 100n, used: 60n, limitAvailable: 50n, amount: 30n })).toBe("ok");
    expect(frameworkFits({ ceiling: 100n, used: 80n, limitAvailable: 50n, amount: 30n })).toBe("over_ceiling");
    expect(frameworkFits({ ceiling: 100n, used: 0n, limitAvailable: 20n, amount: 30n })).toBe("over_limit");
  });
});

describe("signing slots (doc 10 C8)", () => {
  const today = "2026-12-21"; // Monday
  it("needs two to four working-day slots after today", () => {
    expect(validateSlots([{ date: "2026-12-23", from: "09:00", to: "10:30" }, { date: "2026-12-26", from: "11:00", to: "12:30" }], today)).toEqual([]);
    expect(validateSlots([{ date: "2026-12-23", from: "09:00", to: "10:30" }], today)).toContain("between 2 and 4 slots");
    const bad = validateSlots([{ date: "2026-12-24", from: "09:00", to: "10:00" }, { date: "2026-12-21", from: "11:00", to: "10:00" }], today, []);
    expect(bad.join(" ")).toMatch(/not a working day/); // Thursday
    expect(bad.join(" ")).toMatch(/after today/);
    expect(bad.join(" ")).toMatch(/from must be before to/);
    expect(validateSlots([{ date: "2026-12-23", from: "09:00", to: "10:00" }, { date: "2026-12-27", from: "09:00", to: "10:00" }], today, ["2026-12-27"]).join(" ")).toMatch(/not a working day/);
  });
});

describe("machines (doc 10)", () => {
  it("contract, multiple-use contract, payout, guarantee and cheque", () => {
    expect(() => transition("c", CONTRACT, "review", "draft")).not.toThrow();
    expect(() => transition("c", CONTRACT, "draft", "published")).toThrow();
    expect(() => transition("f", FRAMEWORK, "pending", "active")).toThrow();
    expect(() => transition("f", FRAMEWORK, "signed", "active")).not.toThrow();
    expect(() => transition("p", SERVICE_PAYOUT, "prepared", "sent")).toThrow();
    expect(() => transition("g", GUARANTEE, "paid", "issued")).not.toThrow();
    expect(() => transition("q", CHEQUE, "fix", "sent")).not.toThrow();
    expect(() => transition("q", CHEQUE, "ok", "fix")).toThrow();
  });
});

import { worksheetMissing, worksheetAmount, worksheetSteps, predefenseOf } from "../src/index.js";
describe("internal facilities' general worksheet (doc 10 C3)", () => {
  it("needs no Ghazal and no pre-defense; the amount comes from the cost table", () => {
    const w = { project: "خط بسته‌بندی", product: "بسته‌بندی هوشمند", site: "تهران", goal: "افزایش ظرفیت", opPlan: "۶ ماه نصب و راه‌اندازی", costs: { P1: { total: "5000", own: "1000" } }, docs: { costTables: "a", prodPlan: "b", sitePhoto: "c" } };
    expect(worksheetMissing("internal", w)).toEqual([]);
    expect(worksheetAmount("internal", w)).toBe(4000n);
    expect(predefenseOf("internal")).toBeNull();
    expect(worksheetSteps("internal").map((s) => s[0])).not.toContain("pre");
    expect(worksheetMissing("internal", {}).map((m) => m.key)).not.toContain("ghazal");
    expect(worksheetSteps("debt")).toEqual([]);
  });
});

import { PAYMENT_STAGE, SERVICE_REQUEST as SR, NOT_LIVE as NL, firstPayment } from "../src/index.js";
describe("payments after the first (doc 10 C14)", () => {
  it("the first payment follows the contract: its own amount, an equal share, or everything", () => {
    expect(firstPayment(900n, { "مبلغ پرداخت مرحله اول": "300" })).toEqual({ max: 300n, suggested: 300n });
    expect(firstPayment(900n, { "مبلغ پرداخت مرحله اول": "1000" })).toEqual({ max: 900n, suggested: 900n });
    expect(firstPayment(900n, { "تعداد مراحل پرداخت": "4" })).toEqual({ max: 900n, suggested: 225n });
    expect(firstPayment(900n, {})).toEqual({ max: 900n, suggested: 900n });
  });
  it("a payment leads to the next stage or the end; an approved stage can only be paid", () => {
    expect(SR.payout).toEqual(["stages", "completed", "cancelled"]);
    expect(SR.stage_review).toEqual(["stage_approval", "stages", "completed"]);
    expect(SR.stage_approval).toEqual(["payout", "stage_review", "completed"]);
    expect(PAYMENT_STAGE.approved).toEqual(["paid"]);
    expect(NL).toEqual(expect.arrayContaining(["stages", "stage_review", "stage_approval"])); // does not block a new request
  });
});
