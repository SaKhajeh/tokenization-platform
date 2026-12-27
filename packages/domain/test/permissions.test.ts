import { describe, expect, it } from "vitest";
import { pageOf, MAKER_CHECKER, accessIssues, CAPABILITIES, SOD_RULES, WORKFLOW_STEPS, capabilityOf } from "../src/index.js";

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

  it("every step and every maker–checker pair names a capability that exists", () => {
    const keys = CAPABILITIES.map((c) => c.key);
    for (const c of [...WORKFLOW_STEPS.map((s) => s.cap), ...MAKER_CHECKER.flat(), ...keys.map(pageOf).filter((x): x is string => !!x)]) expect(keys).toContain(c);
  });
  it("finds what would stop work: nobody allowed, one person for both sides, a task sent to the wrong role", () => {
    const effective = { "contract.draft": ["analyst"], "contract.approve": ["credit_manager"], "ctype.approve": ["fund_manager"] };
    const steps = [{ key: "a", role: "analyst", cap: "contract.draft" }];
    const run = (people: { id: string; roles: string[] }[], s = steps) => accessIssues({ effective, people, steps: s });
    // the credit manager also works as an analyst, so alone they would have to approve their own contract
    expect(run([{ id: "1", roles: ["credit_manager"] }, { id: "2", roles: ["fund_manager"] }])).toEqual([{ kind: "pair", maker: "contract.draft", checker: "contract.approve" }]);
    expect(run([{ id: "1", roles: ["credit_manager"] }, { id: "2", roles: ["analyst", "fund_manager"] }])).toEqual([]);
    expect(run([{ id: "1", roles: ["credit_manager"] }, { id: "2", roles: ["analyst"] }])).toEqual([{ kind: "nobody", cap: "ctype.approve" }]);
    const ok = [{ id: "1", roles: ["credit_manager"] }, { id: "2", roles: ["analyst", "fund_manager"] }];
    expect(run(ok, [{ key: "a", role: "fund_manager", cap: "contract.draft" }])).toEqual([{ kind: "step", step: "a", role: "fund_manager", cap: "contract.draft" }]);
    expect(accessIssues({ effective: { x: ["analyst", "auditor"] }, people: ok, steps: [{ key: "a", role: "auditor", cap: "x" }] })).toEqual([{ kind: "empty", step: "a", role: "auditor" }]);
  });
});
