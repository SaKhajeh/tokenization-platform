import { describe, expect, it } from "vitest";
import { cashPlan, payoutLines, DISBURSEMENT, PAYOUT_RUN } from "../src/issuance.js";
import { canTransition } from "../src/stateMachines.js";

describe("what the fund owes the investors (doc 10 C26)", () => {
  it("every unit gets the same; a company without units gets no line", () => {
    expect(payoutLines([{ orgId: "a", units: 750n }, { orgId: "b", units: 250n }, { orgId: "c", units: 0n }], 12_400_000n)).toEqual([{ orgId: "a", units: 750n, amount: 9_300_000_000n }, { orgId: "b", units: 250n, amount: 3_100_000_000n }]);
  });
  it("10 billion lent for 17, 14.5 owed at the end: of the 5.25 received early, 2.75 must stay and 2.5 is free", () => {
    const debt = [{ due: "2027-12-20", amount: 14_500n }], q = (due: string, amount: bigint) => ({ due, amount });
    expect(cashPlan(5_250n, debt, [q("2027-12-20", 11_750n)])).toEqual({ keep: 2_750n, free: 2_500n, short: 0n });
    // nothing received yet: all four are still to come and cover the debt
    expect(cashPlan(0n, debt, [q("2027-03-20", 1_750n), q("2027-06-20", 1_750n), q("2027-09-20", 1_750n), q("2027-12-20", 11_750n)])).toEqual({ keep: 0n, free: 0n, short: 0n });
    // the last one is late or falls after the investors' day: the whole debt must be in the wallet
    expect(cashPlan(5_250n, debt, [])).toEqual({ keep: 14_500n, free: 0n, short: 9_250n });
    expect(cashPlan(5_250n, debt, [q("2027-12-21", 11_750n)]).keep).toBe(14_500n);
  });
  it("several offerings: the tightest day decides, and money that comes later does not help an earlier one", () => {
    const debts = [{ due: "2027-06-01", amount: 100n }, { due: "2027-12-01", amount: 200n }];
    expect(cashPlan(150n, debts, [{ due: "2027-09-01", amount: 500n }])).toEqual({ keep: 100n, free: 50n, short: 0n });
    expect(cashPlan(150n, debts, [{ due: "2027-05-01", amount: 60n }]).keep).toBe(240n);
    expect(cashPlan(70n, [], [])).toEqual({ keep: 0n, free: 70n, short: 0n });
  });
  it("machines", () => {
    expect(canTransition(DISBURSEMENT, "prepared", "approved")).toBe(true);
    expect(canTransition(DISBURSEMENT, "prepared", "sent")).toBe(false);
    expect(canTransition(PAYOUT_RUN, "approved", "cancelled")).toBe(false);
  });
});
