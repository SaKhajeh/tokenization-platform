/** The guide's texts match the catalogue, and the practice's recording matches its coaching (doc 11). */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAPABILITIES, GUIDE_KEYS, GUIDE_LESSONS, GUIDE_PRACTICES, capabilityOf } from "@tp/domain";
import { LESSONS } from "../../admin/guide/lessons.js";
import { REQUEST_STATES, REQUEST_STEPS, stepAt } from "../../admin/guide/practice-request.js";

const caps = new Set(CAPABILITIES.map((c) => c.key));
describe("the guide's content (doc 11)", () => {
  it("has a text and questions for every lesson, for permissions that exist", () => {
    expect(Object.keys(LESSONS).sort()).toEqual(GUIDE_LESSONS.map((l) => l.key).sort());
    for (const x of [...GUIDE_LESSONS, ...GUIDE_PRACTICES]) for (const c of x.caps) expect(caps, x.key).toContain(c);
    for (const [k, l] of Object.entries(LESSONS)) {
      expect(l.quiz.length, k).toBeGreaterThan(0);
      for (const q of l.quiz) { expect(q.options.length, q.q).toBeGreaterThan(1); expect(q.options[q.right], q.q).toBeTruthy(); }
      for (const s of l.show ?? []) for (const t of s.steps) for (const c of t.caps ?? []) expect(caps, k).toContain(c);
    }
    expect(GUIDE_KEYS.size).toBe(15 + GUIDE_LESSONS.length + GUIDE_PRACTICES.length);
  });

  it("replays one request: each state belongs to the coached role, who may do it; no real person or company in the file", () => {
    const file = new URL("../../admin/public/practice/request.json", import.meta.url);
    expect(existsSync(file)).toBe(true);
    const text = readFileSync(file, "utf8"), r = JSON.parse(text);
    expect(r.states.length).toBe(REQUEST_STATES);
    r.states.forEach((s: any, i: number) => {
      const c = stepAt(i);
      expect(s.role, `state ${i}`).toBe(c.step.role);
      expect(s.method === null, `state ${i}`).toBe(c.rest);
      if (!s.method) return;
      const route = `${s.method} ${s.path.slice(1).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id")}`;
      expect(r.bodies[s.get["/me/access"]].caps, route).toContain(capabilityOf(s.method, route.split(" ")[1]));
    });
    expect(stepAt(r.states.length - 1).last).toBe(true);
    expect(new Set(REQUEST_STEPS.map((s) => s.role)).size).toBe(5);
    expect(text).not.toMatch(/09(?!120000000)\d{9}/);
  });
});
