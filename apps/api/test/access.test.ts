import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, stepUp, Session } from "./helpers.js";
import { AccessService } from "../src/access/access.service.js";
import { CAPABILITIES, WORKFLOW_STEPS, expandRoles } from "@tp/domain";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MIGRATIONS_DIR, migrate } from "../src/db/migrate.js";
import { invalidateAccess } from "../src/access/access.service.js";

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

  it("a capability never mixes reading with acting, or two roles' actions, so a grant gives only what it says (doc 10 C24)", async () => {
    const by = new Map<string, Set<string>>();
    for (const c of CAPABILITIES) {
      const rs = t.app.get(AccessService).routes().filter((r) => r.cap === c.key);
      if (rs.some((r) => r.method !== "GET" && !/pricing\/quote$/.test(r.path))) by.set(c.key, new Set(rs.map((r) => expandRoles(r.roles.includes("analyst") ? r.roles.filter((x) => x !== "credit_manager") : r.roles).sort().join())));
    }
    expect([...by].filter(([, v]) => v.size > 1).map(([k, v]) => [k, [...v]])).toEqual([]);
    // the built-in role of every step may finish its task
    const m = Object.fromEntries((await t.app.get(AccessService).matrix()).map((c) => [c.key, c.effective]));
    expect(WORKFLOW_STEPS.filter((x) => !expandRoles([x.role]).some((r) => m[x.cap].includes(r))).map((x) => x.key)).toEqual([]);
  });

  it("a role made from the auditor reads and cannot act", async () => {
    const role = (await t.http.post(`${V}/admin/access/roles`).set(fm.auth).send({ title: "ناظر بیرونی", based_on: "auditor" }).expect(201)).body.key;
    await t.http.post(`${V}/admin/access/staff`).set(fm.auth).send({ mobile: "09354440198", full_name: "ناظر", roles: [role] }).expect(201);
    const { login } = await import("./helpers.js"), x = await login(t, "09354440198"), none = "00000000-0000-7000-8000-000000000000";
    await t.http.get(`${V}/admin/kyb`).set(x.auth).expect(200);
    await t.http.get(`${V}/admin/service-payouts`).set(x.auth).expect(200);
    for (const [path, body] of [[`kyb/${none}/decision`, { decision: "approve" }], [`service-requests/${none}/payouts`, {}], [`service-payouts/${none}/cancel`, { reason: "آزمون آزمون" }], [`deposits/lines/${none}/resolve`, {}], ["chain/process", {}], [`tickets`, {}]] as const)
      expect((await t.http.post(`${V}/admin/${path}`).set(x.auth).set(idem()).send(body)).status, path).toBe(403);
    // a role made from the credit manager also has what the analysts have
    const cr = (await t.http.post(`${V}/admin/access/roles`).set(fm.auth).send({ title: "معاون اعتبارات", based_on: "credit_manager" }).expect(201)).body.key;
    const m = (await t.http.get(`${V}/admin/access`).set(fm.auth)).body;
    for (const c of ["contract.draft", "contract.approve", "cases.docs"]) expect(m.matrix.find((y: any) => y.key === c).effective).toContain(cr);
    expect(m.suggestions).toEqual([]);
  });

  it("a custom role is asked about capabilities that came after it; a declined one is not asked again", async () => {
    const role = (await t.http.post(`${V}/admin/access/roles`).set(fm.auth).send({ title: "کارشناس قرارداد", based_on: "analyst" }).expect(201)).body.key;
    await t.db.query(`delete from role_permissions where role = $1 and cap in ('contract.text','loan.propose')`, [role]);
    await t.db.query(`update capability_log set added_at = now() + interval '1 second' where cap in ('contract.text','loan.propose','ctype.approve')`);
    invalidateAccess();
    const get = async () => (await t.http.get(`${V}/admin/access`).set(fm.auth).expect(200)).body;
    const mine = async () => (await get()).suggestions.find((x: any) => x.role === role);
    expect((await mine()).caps.sort()).toEqual(["contract.text", "loan.propose"]); // the analysts do not approve types
    await t.db.query(`insert into tasks (id, title, linked_type, linked_id, assignee_role, source, workflow_key) values (gen_random_uuid(), 'x', 'access', 'roles', 'super_admin', 'workflow', 'access.review')`);
    const review = (s: Session, grant: string[]) => t.http.post(`${V}/admin/access/roles/${role}/review`).set(s.auth).send({ grant });
    expect((await review(an, [])).status).toBe(403);
    expect((await review(fm, ["ctype.approve"])).body.error.code).toBe("UNKNOWN_CAPABILITY");
    await review(fm, ["contract.text"]).expect(200);
    expect(await mine()).toBeUndefined();
    const eff = (await get()).matrix;
    expect(["contract.text", "loan.propose"].map((c) => eff.find((x: any) => x.key === c).effective.includes(role))).toEqual([true, false]);
    expect((await t.db.query(`select status from tasks where workflow_key = 'access.review'`)).rows.every((x: any) => x.status === "done")).toBe(true);
    // taking one away in the matrix is also a decision
    await perm(fm, role, "contract.text", null).expect(200);
    expect(await mine()).toBeUndefined();
  });

  it("the access page says what would stop work", async () => {
    const issues = async () => (await t.http.get(`${V}/admin/access`).set(fm.auth).expect(200)).body.issues;
    expect(await issues()).toContainEqual({ kind: "nobody", cap: "srpay.prepare" }); // no finance officer in this test
    await t.http.put(`${V}/admin/access/chains/contract.approve`).set(fm.auth).send({ role: "compliance_officer", hours: 10 }).expect(200);
    expect(await issues()).toContainEqual({ kind: "step", step: "contract.approve", role: "compliance_officer", cap: "contract.approve" });
    await t.http.put(`${V}/admin/access/chains/contract.approve`).set(fm.auth).send({ role: null, hours: null }).expect(200);
    expect((await issues()).some((x: any) => x.step === "contract.approve")).toBe(false);
  });

  it("updating a copy with custom roles: decisions are kept, powers copied by mistake are taken back (migration 035)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mig-"));
    for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x < "035")) cpSync(join(MIGRATIONS_DIR, f), join(dir, f));
    const { PgliteDb } = await import("../src/db/db.js"), { PGlite } = await import("@electric-sql/pglite");
    const db = new PgliteDb(new PGlite());
    try {
      await migrate(db, dir);
      await db.query(`insert into custom_roles (key, title, based_on, created_at) values ('custom_1','ناظر','auditor','2026-12-01'), ('custom_2','کارشناس','analyst','2026-12-01'), ('custom_3','از ناظر','custom_1','2026-12-02')`);
      await db.query(`insert into role_permissions (role, cap, granted, updated_at) values
        ('custom_1','kyb.decide',true,'2026-12-01'), ('custom_1','srpay.prepare',true,'2026-12-05'), ('custom_1','tickets',true,'2026-12-01'), ('custom_3','kyb.decide',true,'2026-12-02'),
        ('custom_2','contract.draft',true,'2026-12-01'), ('custom_2','sr.review',true,'2026-12-01'), ('analyst','tickets',false,'2026-12-03')`);
      await migrate(db);
      const has = (await db.query(`select role, cap, granted from role_permissions order by role, cap`)).rows.map((r: any) => `${r.role} ${r.cap} ${r.granted}`);
      expect(has).toEqual([
        "analyst tickets false", "analyst tickets.view false",
        "custom_1 kyb.view true", // copied from the auditor: reading only
        "custom_1 srpay.cancel true", "custom_1 srpay.prepare true", "custom_1 srpay.view true", // given later by a person: kept whole
        "custom_1 tickets.view true", "custom_2 contract.draft true", "custom_2 guarantee.return true", "custom_2 sr.review true", "custom_2 sr.visit true", "custom_3 kyb.view true",
      ]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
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
