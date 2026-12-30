import { describe, expect, it } from "vitest";
import {
  DEFAULT_SERVICE_RULES as R, SERVICE_REQUEST, INQUIRY, canTransition, capCheck, eligibility, letterCapacity, salesBand, validateRules,
} from "../src/index.js";

const bn = (toman: number) => BigInt(toman) * 10n * 1_000_000_000n; // billion toman → rials

describe("eligibility by sales (Innovation and Prosperity Fund guidelines)", () => {
  it("puts sales in three bands", () => {
    expect(salesBand(bn(5), R)).toBe(1);
    expect(salesBand(bn(7), R)).toBe(1);
    expect(salesBand(bn(30), R)).toBe(2);
    expect(salesBand(bn(70), R)).toBe(2);
    expect(salesBand(bn(71), R)).toBe(3);
  });
  it("allows everything up to 7 bn toman, all but prototyping up to 70 bn, nothing above", () => {
    expect(eligibility("prototype", bn(5), R)).toBeNull();
    expect(eligibility("prototype", bn(30), R)?.code).toBe("SALES_MID_EXCLUDED");
    expect(eligibility("growth", bn(30), R)).toBeNull();
    expect(eligibility("guarantee", bn(30), R)).toBeNull();
    expect(eligibility("guarantee", bn(90), R)?.code).toBe("SALES_ABOVE_BAND");
    expect(eligibility("contract", bn(90), R)?.code).toBe("SALES_ABOVE_BAND");
    expect(eligibility("prototype", null, R)).toBeNull();
  });
});

describe("caps per route", () => {
  it("prototyping: free to 1 bn, with approval to 2 bn", () => {
    expect(capCheck("prototype", bn(1), R)).toBe("free");
    expect(capCheck("prototype", bn(1) + 1n, R)).toBe("innovation_approval");
    expect(capCheck("prototype", bn(2), R)).toBe("innovation_approval");
    expect(capCheck("prototype", bn(2) + 1n, R)).toBe("over");
  });
  it("working capital 2 / 8 bn, pre-industrial and industrial 4 / 8 bn; no cap for leasing, istisna, guarantee", () => {
    expect(capCheck("growth", bn(3), R)).toBe("innovation_approval");
    expect(capCheck("industrial", bn(3), R)).toBe("free");
    expect(capCheck("industrial", bn(9), R)).toBe("over");
    expect(capCheck("leasing", bn(500), R)).toBe("free");
    expect(capCheck("guarantee", bn(500), R)).toBe("free");
  });
  it("validates edited rules", () => {
    expect(validateRules(R)).toEqual([]);
    expect(validateRules({ ...R, band1: R.band2 })).toContain("band1 must be below band2");
    expect(validateRules({ ...R, caps: { growth: { free: "9", max: "8" } } })[0]).toMatch(/free must not exceed max/);
    expect(validateRules({ ...R, midExcluded: ["guarantee" as never] })[0]).toMatch(/unknown route/);
  });
});

describe("a request letter against the credit limit", () => {
  const L = { available: "300000000000", ceilings: { guarantee: { cheque: "400000000000", mortgage_2: "600000000000", mortgage_1: "1000000000000" }, facility: { cheque: "100000000000", mortgage_2: "150000000000", mortgage_1: "250000000000" } } };
  it("uses the cheque ceiling unless property is offered", () => {
    expect(letterCapacity("contract", ["cheque", "promissory"], L)).toBe(100_000_000_000n);
    expect(letterCapacity("contract", ["cheque", "property"], L)).toBe(250_000_000_000n);
  });
  it("takes the facilities in use off the facility ceiling, never below zero, and leaves the guarantee alone (doc 10 C29)", () => {
    const used = { ...L, facility_used: "120000000000" };
    expect(letterCapacity("contract", ["property"], used)).toBe(130_000_000_000n);
    expect(letterCapacity("debt", ["property"], used)).toBe(0n);
    expect(letterCapacity("guarantee", ["cheque"], used)).toBe(300_000_000_000n);
  });
  it("draws the guarantee from what is left of the limit, scaled to the class", () => {
    expect(letterCapacity("guarantee", ["cheque"], L)).toBe(300_000_000_000n);
    expect(letterCapacity("guarantee", ["property"], L)).toBe(750_000_000_000n);
  });
});

describe("state machines", () => {
  it("a letter goes to the limit or straight to the worksheet; a short limit can be fixed", () => {
    expect(canTransition(SERVICE_REQUEST, "letter", "limit")).toBe(true);
    expect(canTransition(SERVICE_REQUEST, "letter", "worksheet")).toBe(true);
    expect(canTransition(SERVICE_REQUEST, "limit_short", "worksheet")).toBe(true);
    expect(canTransition(SERVICE_REQUEST, "worksheet", "letter")).toBe(false);
    expect(canTransition(INQUIRY, "done", "submitted")).toBe(false);
  });
});

describe("investment requests (doc 09 D7)", () => {
  it("allows the four decisions from submitted and keeps crowdfunding final", async () => {
    const { INVESTMENT, INVESTMENT_DECISIONS } = await import("../src/services.js");
    const { canTransition, terminalStates } = await import("../src/stateMachines.js");
    for (const d of INVESTMENT_DECISIONS) expect(canTransition(INVESTMENT, "submitted", d)).toBe(true);
    expect(canTransition(INVESTMENT, "more_docs", "submitted")).toBe(true);
    expect(canTransition(INVESTMENT, "scoring", "crowdfunding")).toBe(true);
    expect(canTransition(INVESTMENT, "crowdfunding", "rejected")).toBe(false);
    expect(terminalStates(INVESTMENT).sort()).toEqual(["crowdfunding", "rejected", "withdrawn"]);
  });
});

describe("service rates (S25)", () => {
  it("accepts the defaults and rejects out-of-range or unknown entries", async () => {
    const { DEFAULT_SERVICE_RATES, validateRates } = await import("../src/services.js");
    expect(validateRates(DEFAULT_SERVICE_RATES.bps)).toEqual([]);
    expect(validateRates({ ...DEFAULT_SERVICE_RATES.bps, growth: 10001 })).toHaveLength(1);
    expect(validateRates({ ...DEFAULT_SERVICE_RATES.bps, foo: 1 } as any)).toHaveLength(1);
    const { guarantee: _g, ...missing } = DEFAULT_SERVICE_RATES.bps;
    expect(validateRates(missing as any)).toHaveLength(1);
  });
});
