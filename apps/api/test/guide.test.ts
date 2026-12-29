/** The guide's progress (doc 11): per person, only known items, and the administrators' overview. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GUIDE_LESSONS } from "@tp/domain";
import { addMember, makeApp, orgWithAdmin, staff, type TestApp } from "./helpers.js";

const V = "/api/v1";
let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t?.close?.(); });
const put = (s: any, key: string, state = "done") => t.http.put(`${V}/me/guide/${key}`).set(s.auth).send({ state });
const mine = async (s: any) => Object.fromEntries((await t.http.get(`${V}/me/guide`).set(s.auth).expect(200)).body.items.map((x: any) => [x.key, x.state]));

describe("guide progress (doc 11)", () => {
  it("is each person's own; a finished item stays finished; unknown items are refused", async () => {
    const { admin, orgId } = await orgWithAdmin(t, "09127770001", "008111222", "1477001112");
    const prep = await addMember(t, admin, orgId, "09127770002", "preparer");
    expect((await t.http.get(`${V}/me/guide`)).status).toBe(401);
    expect(await mine(admin)).toEqual({});
    await put(admin, "tour:org_admin", "skipped").expect(200);
    await put(admin, "tour:org_admin").expect(200);
    expect((await put(admin, "tour:org_admin", "skipped").expect(200)).body.state).toBe("done");
    expect(await mine(admin)).toEqual({ "tour:org_admin": "done" });
    expect(await mine(prep)).toEqual({});
    expect((await put(admin, "tour:anything")).status).toBe(400);
    expect((await put(admin, "lesson:users", "maybe")).status).toBe(400);
  });

  it("shows the administrators who finished what the guide has for them", async () => {
    const sa = await staff(t, "09127770003", "super_admin"), au = await staff(t, "09127770004", "auditor");
    await put(au, "tour:auditor").expect(200);
    expect((await t.http.get(`${V}/admin/guide/progress`).set(au.auth)).status).toBe(403);
    const all = (await t.http.get(`${V}/admin/guide/progress`).set(sa.auth).expect(200)).body as any[];
    const a = all.find((x) => x.mobile === "09127770004"), s = all.find((x) => x.mobile === "09127770003");
    expect(a.items.find((x: any) => x.key === "tour:auditor").done).toBe(true);
    expect(a.items.some((x: any) => x.key === "lesson:users")).toBe(false); // the auditor cannot manage users
    expect(s.items.map((x: any) => x.key)).toEqual(expect.arrayContaining(["tour:super_admin", "lesson:users", "lesson:sod", "practice:access"]));
    expect(a.items.filter((x: any) => x.key.startsWith("lesson:")).length).toBeLessThan(GUIDE_LESSONS.length);
  });
});
