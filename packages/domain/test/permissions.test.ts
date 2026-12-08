import { describe, expect, it } from "vitest";
import { CAPABILITIES, SOD_RULES, WORKFLOW_STEPS, capabilityOf } from "../src/index.js";

describe("staff administration catalogue (doc 09 S11)", () => {
  it("has unique capabilities, steps and rules, and finds a route's capability", () => {
    const uniq = (a: string[]) => new Set(a).size === a.length;
    expect(uniq(CAPABILITIES.map((c) => c.key))).toBe(true);
    expect(uniq(WORKFLOW_STEPS.map((s) => s.key))).toBe(true);
    expect(uniq(SOD_RULES.map((s) => s.key))).toBe(true);
    expect(capabilityOf("post", "/admin/service-requests/:id/committee")).toBe("sr.committee");
    expect(capabilityOf("GET", "admin/unknown")).toBeNull();
    expect(SOD_RULES.filter((r) => r.locked).every((r) => r.default)).toBe(true);
  });
});
