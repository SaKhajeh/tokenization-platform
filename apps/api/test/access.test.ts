import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, stepUp, Session } from "./helpers.js";
import { AccessService } from "../src/access/access.service.js";
import { CAPABILITIES } from "@tp/domain";

let t: TestApp;
let sa: Session, fm: Session, an: Session, an2: Session, cm: Session, co: Session;
beforeAll(async () => {
  t = await makeApp();
  sa = await staff(t, "09354440101", "super_admin");
  fm = await staff(t, "09354440102", "fund_manager");
  an = await staff(t, "09354440103", "analyst");
  an2 = await staff(t, "09354440104", "analyst");
  cm = await staff(t, "09354440105", "credit_manager");
  co = await staff(t, "09354440106", "compliance_officer");
});
afterAll(async () => t.close());
const V = "/api/v1";
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const perm = (s: Session, role: string, cap: string, granted: boolean | null) => t.http.put(`${V}/admin/access/permissions`).set(s.auth).send({ role, cap, granted });
async function letter() {
  const up = (await t.http.post(`${V}/admin/access/substitutions/upload-url`).set(fm.auth).send({ filename: "hokm.pdf", mime: "application/pdf", size: 1000 }).expect(200)).body;
  t.storage.put(`platform/delegations/${up.document_id}`, 1000);
  await t.http.post(`${V}/admin/access/substitutions/upload-complete`).set(fm.auth).send({ document_id: up.document_id, sha256: "c".repeat(64) }).expect(200);
  return up.document_id as string;
}

describe("staff administration (doc 09 S11)", () => {
  it("maps every staff route to a capability, each route once", () => {
    const routes = t.app.get(AccessService).routes();
    expect(routes.length).toBeGreaterThan(140);
    expect(routes.filter((r) => !r.cap).map((r) => `${r.method} ${r.path}`)).toEqual([]);
    const all = CAPABILITIES.flatMap((c) => c.routes);
    expect(new Set(all).size).toBe(all.length);
  });

  it("a read allows every role that may read anything in its capability, so the menu and the page agree", async () => {
    const tok = await staff(t, "09354440130", "tokenisation_officer");
    expect((await t.http.get(`${V}/me/access`).set(tok.auth)).body.caps).toContain("param.view");
    await t.http.get(`${V}/admin/service-rules`).set(tok.auth).expect(200);
    await t.http.get(`${V}/admin/tariffs`).set(tok.auth).expect(200);
    // writes keep their exact roles
    expect((await t.http.put(`${V}/admin/service-rules`).set(tok.auth).send({})).status).toBe(403);
  });

  it("the matrix grants and revokes capabilities; custom roles start from a role; the super admin cannot be locked out", async () => {
    expect((await t.http.get(`${V}/admin/access`).set(an.auth)).status).toBe(403);
    const ov = (await t.http.get(`${V}/admin/access`).set(fm.auth).expect(200)).body;
    expect(ov.matrix.find((c: any) => c.key === "inq.view").effective).toEqual(expect.arrayContaining(["analyst", "credit_manager"]));
    // revoke from analysts, then back to the built-in roles
    await t.http.get(`${V}/admin/service-inquiries`).set(an.auth).expect(200);
    await perm(fm, "analyst", "inq.view", false).expect(200);
    expect((await t.http.get(`${V}/admin/service-inquiries`).set(an.auth)).status).toBe(403);
    expect((await t.http.get(`${V}/me/access`).set(an.auth)).body.caps).not.toContain("inq.view");
    await perm(sa, "analyst", "inq.view", null).expect(200);
    await t.http.get(`${V}/admin/service-inquiries`).set(an.auth).expect(200);
    // a custom role copies the analyst's capabilities; a person with only that role works through the matrix
    const role = (await t.http.post(`${V}/admin/access/roles`).set(fm.auth).send({ title: "کارشناس سرمایه‌گذاری", based_on: "analyst" }).expect(201)).body;
    const x = (await t.http.post(`${V}/admin/access/staff`).set(fm.auth).send({ mobile: "09354440199", full_name: "کارشناس تازه", roles: [role.key] }).expect(201)).body;
    expect(x.id).toBeTruthy();
    const { login } = await import("./helpers.js");
    const xs = await login(t, "09354440199");
    await t.http.get(`${V}/admin/service-inquiries`).set(xs.auth).expect(200);
    expect((await t.http.get(`${V}/admin/kyb`).set(xs.auth)).status).toBe(403);
    await perm(fm, role.key, "kyb.decide", true).expect(200);
    await t.http.get(`${V}/admin/kyb`).set(xs.auth).expect(200);
    expect((await perm(fm, "super_admin", "admin.users", false)).body.error.code).toBe("LOCKED");
    expect((await t.http.put(`${V}/admin/access/staff/${x.id}/roles`).set(fm.auth).send({ roles: ["nonexistent_role"] })).body.error.code).toBe("UNKNOWN_ROLE");
  });

  it("suspension stops staff access; nobody suspends themselves", async () => {
    const s = await staff(t, "09354440110", "analyst");
    await t.http.get(`${V}/admin/service-inquiries`).set(s.auth).expect(200);
    expect((await t.http.post(`${V}/admin/access/staff/${fm.userId}/suspend`).set(fm.auth).send({ reason: "آزمون" })).body.error.code).toBe("SELF_CHANGE");
    await t.http.post(`${V}/admin/access/staff/${s.userId}/suspend`).set(fm.auth).send({ reason: "پایان همکاری" }).expect(200);
    expect((await t.http.get(`${V}/admin/service-inquiries`).set(s.auth)).status).toBe(403);
    await t.http.post(`${V}/admin/access/staff/${s.userId}/reactivate`).set(sa.auth).expect(200);
    await t.http.get(`${V}/admin/service-inquiries`).set(s.auth).expect(200);
  });

  it("a substitute acts with the absent person's roles for the period, recorded as on behalf of them", async () => {
    expect((await t.http.get(`${V}/admin/investment-requests`).set(an2.auth)).status).toBe(403);
    expect((await t.http.post(`${V}/admin/access/substitutions`).set(fm.auth).send({ absent_user_id: fm.userId, substitute_user_id: an2.userId, from_date: today(), to_date: today(), letter_document_id: "00000000-0000-7000-8000-000000000000" })).body.error.code).toBe("LETTER_REQUIRED");
    const sub = (await t.http.post(`${V}/admin/access/substitutions`).set(sa.auth).send({ absent_user_id: fm.userId, substitute_user_id: an2.userId, from_date: today(), to_date: today(), letter_document_id: await letter(), note: "مرخصی" }).expect(201)).body;
    await t.http.get(`${V}/admin/investment-requests`).set(an2.auth).expect(200);
    const me = (await t.http.get(`${V}/me/access`).set(an2.auth)).body;
    expect(me.acting_for[0].user_id).toBe(fm.userId);
    expect(me.own_roles).toEqual(["analyst"]);
    // an action only the substitution allows is recorded on behalf of the absent person; their own role's action is not
    await t.http.put(`${V}/admin/access/sod/param2`).set(an2.auth).send({ enabled: false }).expect(200);
    const row = (await t.db.query(`select actor_user_id, on_behalf_of from audit_log where action = 'sod.changed' order by id desc limit 1`)).rows[0];
    expect(row).toMatchObject({ actor_user_id: an2.userId, on_behalf_of: fm.userId });
    expect((await t.http.get(`${V}/admin/access/substitutions/${sub.id}/letter`).set(sa.auth).expect(200)).body.url).toBeTruthy();
    // the audit chain still verifies with the new field
    const { AuditService } = await import("../src/audit/audit.service.js");
    expect((await t.app.get(AuditService).verify()).ok).toBe(true);
    await t.http.post(`${V}/admin/access/substitutions/${sub.id}/end`).set(fm.auth).expect(200);
    expect((await t.http.get(`${V}/admin/investment-requests`).set(an2.auth)).status).toBe(403);
  });

  it("chains route a step's task to another role with another deadline", async () => {
    const a = await approvedOrg(t, 901, { compliance: co });
    await t.http.put(`${V}/admin/access/chains/consultation.confirm`).set(fm.auth).send({ role: "credit_manager", hours: 10 }).expect(200);
    const av = (await t.http.get(`${V}/consultations/availability`).set(a.admin.auth).set(a.org)).body;
    const c = (await t.http.post(`${V}/consultations`).set(a.admin.auth).set(a.org).set(idem()).send({ date: av.days.find((d: any) => !d.off).date, slot: "09", mode: "phone", topic: "services" }).expect(201)).body;
    expect((await t.db.query(`select assignee_role from tasks where linked_id = $1`, [c.id])).rows[0].assignee_role).toBe("credit_manager");
    expect((await t.http.get(`${V}/admin/tasks`).set(cm.auth)).body.some((x: any) => x.linked_id === c.id)).toBe(true);
    // past its deadline the task is escalated to the fund manager's list
    expect((await t.http.get(`${V}/admin/tasks`).set(fm.auth)).body.some((x: any) => x.linked_id === c.id)).toBe(false);
    await t.db.query(`update tasks set due_date = '2026-01-01' where linked_id = $1`, [c.id]);
    expect((await t.http.post(`${V}/admin/jobs/task-escalation/run`).set(sa.auth).expect(200)).body.escalated).toBeGreaterThan(0);
    expect((await t.http.get(`${V}/admin/tasks`).set(fm.auth)).body.find((x: any) => x.linked_id === c.id).escalated_at).toBeTruthy();
    await t.http.put(`${V}/admin/access/chains/consultation.confirm`).set(fm.auth).send({ role: null, hours: null }).expect(200);
  });

  it("separation of duties: a second approver for rules; one part of a request's review per person", async () => {
    await t.http.put(`${V}/admin/access/sod/param2`).set(fm.auth).send({ enabled: true }).expect(200);
    expect((await t.http.put(`${V}/admin/access/sod/maker`).set(fm.auth).send({ enabled: false })).body.error.code).toBe("LOCKED");
    const rules = (await t.http.get(`${V}/admin/service-rules`).set(cm.auth)).body;
    const body = { band1: rules.band1, band2: rules.band2, midExcluded: [], caps: rules.caps, note: "بدون استثنا میان دو مرز" };
    const p = (await t.http.put(`${V}/admin/service-rules`).set(cm.auth).send(body).expect(200)).body;
    expect(p.pending).toBe(true);
    expect((await t.http.put(`${V}/admin/service-rules`).set(an.auth).send(body)).body.error.code).toBe("CHANGE_PENDING");
    const decide = async (s: Session, approve: boolean) => {
      const path = `${V}/admin/param-changes/${p.change_id}/decision`, b = { approve };
      const su = await stepUp(t, s, "POST", path, b);
      return t.http.post(path).set(s.auth).set("x-step-up-token", su).set(idem()).send(b);
    };
    expect((await decide(cm, true)).body.error.code).toBe("SELF_APPROVAL");
    const r = (await decide(an, true).then((x) => x.body));
    expect(r).toMatchObject({ status: "approved", result: { version: rules.version + 1, midExcluded: [] } });
    await t.http.put(`${V}/admin/access/sod/param2`).set(fm.auth).send({ enabled: false }).expect(200);

    // one person in review and in committee of the same request is refused
    const both = await staff(t, "09354440120", "analyst", "fund_manager");
    const a = await approvedOrg(t, 902, { compliance: co });
    const id = "01a00000-0000-7000-8000-000000000902";
    await t.db.query(`insert into service_requests (id, org_id, request_no, service, status, subject, amount_rials, created_by, worksheet_amount) values ($1,$2,'SR-T-902','guarantee','submitted','آزمون',10000000000,$3,10000000000)`, [id, a.orgId, a.admin.userId]);
    await t.http.post(`${V}/admin/service-requests/${id}/screening`).set(both.auth).set(idem()).send({ outcome: "pass" }).expect(200);
    await t.db.query(`update service_requests set status = 'committee' where id = $1`, [id]);
    const c = await t.http.post(`${V}/admin/service-requests/${id}/committee`).set(both.auth).set(idem()).send({ decision: "reject", meeting_on: today(), note: "طرح در حوزه‌ی صندوق نیست." });
    expect(c.body.error.code).toBe("SOD_ONE_ROLE");
    await t.http.put(`${V}/admin/access/sod/one_role`).set(fm.auth).send({ enabled: false }).expect(200);
    await t.http.post(`${V}/admin/service-requests/${id}/committee`).set(both.auth).set(idem()).send({ decision: "reject", meeting_on: today(), note: "طرح در حوزه‌ی صندوق نیست." }).expect(200);
  });
});
