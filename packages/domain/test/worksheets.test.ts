import { describe, expect, it } from "vitest";
import { worksheetAmount, worksheetMissing, worksheetSteps, worksheetDocs, preDefenseDraft, type Worksheet } from "../src/worksheets.js";
import { SERVICE_REQUEST, canTransition } from "../src/index.js";

describe("worksheets (doc 09 S21–S24)", () => {
  it("amount = Σ from the facility over the route's cost lines; other lines are ignored", () => {
    const w: Worksheet = { costs: { P3: { total: "5000000000", own: "1000000000" }, P6: { total: "2000000000", own: "3000000000" }, P1: { total: "9000000000" } } };
    expect(worksheetAmount("growth", w)).toBe(4_000_000_000n); // P1 is not a growth cost; P6 own > total counts 0
    expect(worksheetAmount("guarantee", { gAmount: "7000000000" })).toBe(7_000_000_000n);
  });
  it("steps: the pre-defense only for routes that have one", () => {
    expect(worksheetSteps("growth").map((s) => s[0])).toContain("pre");
    expect(worksheetSteps("leasing").map((s) => s[0])).not.toContain("pre");
    expect(worksheetSteps("guarantee").map((s) => s[0])).toEqual(["company", "detail", "docs", "review"]);
  });
  it("lists what a guarantee form still needs; a bid needs no contract number", () => {
    const keys = (w: Worksheet) => worksheetMissing("guarantee", w).map((x) => x.key);
    expect(keys({})).toEqual(expect.arrayContaining(["contactName", "repNc", "gType", "gAmount", "contractNo", "beneficiary", "doc.gContract"]));
    const bid = keys({ gType: "bid" });
    expect(bid).not.toContain("contractNo");
    const full: Worksheet = { contactName: "رابط", contactMobile: "09121234567", companyPhone: "02188", repName: "نماینده", repNc: "0012345678", gType: "performance", gAmount: "1000", gMonths: "12",
      project: "قرارداد", contractNo: "1", contractAmount: "5000", changePct: "25", beneficiary: "کارفرما", benNid: "10101010101", benKind: "gov", benPhone: "021", feeMode: "fee", docs: { gContract: "d1" } };
    expect(keys(full)).toEqual([]);
  });
  it("depends on answers: upgrade table, leasing buyer gazette, two-party buyer id", () => {
    expect(worksheetDocs("prototype", { goal: "upgrade" }).map((d) => d.key)).toContain("upgrade");
    expect(worksheetDocs("leasing", { overlap: "yes" }).map((d) => d.key)).toContain("buyerGazette");
    expect(worksheetMissing("leasing", { buyerId: "123" }).map((x) => x.key)).toContain("buyerId");
    expect(preDefenseDraft("growth", { product: "حسگر", prodFrom: "200", prodTo: "600", prodUnit: "دستگاه" }).goal).toContain("از 200 به 600");
  });
  it("the request continues after the worksheet through review stages", () => {
    expect(canTransition(SERVICE_REQUEST, "worksheet", "submitted")).toBe(true);
    expect(canTransition(SERVICE_REQUEST, "returned", "submitted")).toBe(true);
    expect(canTransition(SERVICE_REQUEST, "visit", "committee")).toBe(true);
    expect(canTransition(SERVICE_REQUEST, "committee", "contract")).toBe(false);
  });
});
