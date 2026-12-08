import { describe, expect, it } from "vitest";
import { planPayout, DISBURSEMENT, PAYOUT_RUN } from "../src/issuance.js";
import { canTransition } from "../src/stateMachines.js";

const H = [{ orgId: "a", units: 750n }, { orgId: "b", units: 250n }];
const base = { holdings: H, investorTotalPerUnit: 12_400_000n, spreadPerUnit: 300_000n, paid: { fund: 0n, investors: 0n }, order: "fund_first" as const };

describe("payout plan (doc 09 S20, D27)", () => {
  it("full repayment: the fund takes its spread and every unit gets face + investor return", () => {
    const p = planPayout({ ...base, collectedTotal: 12_700_000n * 1000n });
    expect(p.toFund).toBe(300_000_000n);
    expect(p.perUnit).toBe(12_400_000n);
    expect(p.lines).toEqual([{ orgId: "a", units: 750n, amount: 9_300_000_000n }, { orgId: "b", units: 250n, amount: 3_100_000_000n }]);
    expect(p.undistributed).toBe(0n);
    expect(p.fullyRepaid).toBe(true);
  });
  it("default: recoveries are distributed in runs; the cumulative waterfall never overpays a side", () => {
    // first recovery 6.3 bn: fund first takes 300 m, 6 bn to holders → 6 m per unit
    const r1 = planPayout({ ...base, collectedTotal: 6_300_000_000n });
    expect(r1.toFund).toBe(300_000_000n);
    expect(r1.perUnit).toBe(6_000_000n);
    expect(r1.fullyRepaid).toBe(false);
    // second recovery brings the total to 10 bn: nothing more to the fund; 3.7 bn more to holders → 3.7 m per unit
    const r2 = planPayout({ ...base, collectedTotal: 10_000_000_000n, paid: { fund: r1.toFund, investors: r1.toInvestors } });
    expect(r2.toFund).toBe(0n);
    expect(r2.perUnit).toBe(3_700_000n);
    // investors_first: holders before the fund
    const r3 = planPayout({ ...base, order: "investors_first", collectedTotal: 6_300_000_000n });
    expect(r3.toFund).toBe(0n);
    expect(r3.perUnit).toBe(6_300_000n);
  });
  it("rounds per unit down and keeps the remainder", () => {
    const p = planPayout({ ...base, holdings: [{ orgId: "a", units: 3n }], spreadPerUnit: 0n, collectedTotal: 10n });
    expect(p.perUnit).toBe(3n);
    expect(p.undistributed).toBe(1n);
  });
  it("machines", () => {
    expect(canTransition(DISBURSEMENT, "prepared", "approved")).toBe(true);
    expect(canTransition(DISBURSEMENT, "prepared", "sent")).toBe(false);
    expect(canTransition(PAYOUT_RUN, "approved", "cancelled")).toBe(false);
  });
});
