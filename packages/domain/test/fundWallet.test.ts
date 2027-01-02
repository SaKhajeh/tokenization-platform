import { describe, expect, it } from "vitest";
import { FUND_TRANSFER, bankGap, canTransition, pickPayer } from "../src/index.js";

describe("the fund's accounts and wallet (doc 10 C32–C33)", () => {
  it("pays from the main account, then from the fullest that has enough", () => {
    const a = [{ id: "a", main: true, free: 50n }, { id: "b", main: false, free: 80n }, { id: "c", main: false, free: 120n }];
    expect(pickPayer(a, 50n)).toBe("a");
    expect(pickPayer(a, 60n)).toBe("c");
    expect(pickPayer(a, 121n)).toBeNull();
    expect(pickPayer([], 1n)).toBeNull();
  });
  it("a transfer on its way is not a difference, whether or not the bank has taken it yet", () => {
    expect(bankGap(100n, 30n, 100n)).toBe(0n);
    expect(bankGap(100n, 30n, 70n)).toBe(0n);
    expect(bankGap(100n, 30n, 60n)).toBe(-10n);
    expect(bankGap(100n, 30n, 105n)).toBe(5n);
  });
  it("nothing is sent without approval, and nothing approved is approved again", () => {
    expect(canTransition(FUND_TRANSFER, "prepared", "sent")).toBe(false);
    expect(canTransition(FUND_TRANSFER, "approved", "sent")).toBe(true);
    expect(canTransition(FUND_TRANSFER, "completed", "cancelled")).toBe(false);
  });
});
