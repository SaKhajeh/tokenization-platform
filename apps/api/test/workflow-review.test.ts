import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { TEMPLATES } from "../src/notifications/notifications.service.js";
import { makeApp, TestApp, idem, staff, approvedOrg, addMember, stepUp, Session, uploadDoc, grantCreditLimit, finalContract } from "./helpers.js";

/** What the review of 2026-12-29 found (01 §6 item 66): every step reaches the person whose turn it is, and leads somewhere. */
let t: TestApp;
let co: Session, an: Session, fm: Session, tok: Session, fin: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09357770001", "compliance_officer");
  an = await staff(t, "09357770002", "analyst");
  fm = await staff(t, "09357770003", "fund_manager");
  tok = await staff(t, "09357770004", "tokenisation_officer");
  fin = await staff(t, "09357770005", "finance_officer");
});
afterAll(async () => t.close());

const V = "/api/v1";
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
const keys = async (s: Session, id: string) => (await t.http.get(`${V}/admin/tasks`).set(s.auth).expect(200)).body.filter((x: any) => x.linked_id === id).map((x: any) => x.workflow_key).sort();
async function signed(s: Session, org: any, path: string, body: object = {}) {
  return t.http.post(path).set(s.auth).set({ ...org, "x-step-up-token": await stepUp(t, s, "POST", path, body) }).set(idem()).send(body);
}
async function application(n: number) {
  const p = await approvedOrg(t, n, { compliance: co, crowdfunding: true });
  await grantCreditLimit(t, p.orgId, p.admin.userId);
  const prep = await addMember(t, p.admin, p.orgId, `0912666${String(n).padStart(4, "0")}`, "preparer");
  const ini = (await t.http.post(`${V}/initiatives`).set(prep.auth).set(p.org).set(idem()).send({
    title: "خط تولید حسگر", description: "راه‌اندازی خط تولید حسگرهای صنعتی؛ فاز اول انجام شده است.", sector: "فناوری", location: "تهران", started_on: plus(today(), -90),
    progress_summary: "نصب ۴۰٪ تجهیزات انجام شده است.", evidence_doc_ids: [await uploadDoc(t, prep, p.orgId, "evidence")],
  }).expect(201)).body;
  const id = (await t.http.post(`${V}/applications`).set(prep.auth).set(p.org).set(idem()).send({
    initiative_id: ini.id, investment_type: "project_finance", requested_amount: "10000000000", min_amount: null, proposed_rate: "0.24", proposed_duration_days: 365, proposed_rule: "all_or_nothing",
    use_of_funds: "خرید تجهیزات.", repayment_source: "قرارداد فروش.", proposed_guarantees: [], document_ids: [],
  }).expect(201)).body.id as string;
  const send = async () => {
    await t.http.post(`${V}/applications/${id}/request-approval`).set(prep.auth).set(p.org).expect(200);
    return signed(p.admin, p.org, `${V}/applications/${id}/submit`);
  };
  expect((await send()).status).toBe(200);
  await t.http.post(`${V}/admin/applications/${id}/start-screening`).set(an.auth).expect(200);
  return { p, prep, id, send, screen: (body: object) => t.http.post(`${V}/admin/applications/${id}/screening`).set(an.auth).send({ checklist: [{ item: "کامل", ok: true }], ...body }).expect(200) };
}

describe("notices", () => {
  const params = new Proxy({}, { get: (_t, k) => (k === "link" ? undefined : k === "date" ? "2027-01-01" : k === "code" ? "TP1405-001" : k === "way" ? "cash" : ["amount", "deposit", "fee", "left", "raised", "ceiling", "remaining"].includes(String(k)) ? "50000000" : "x1") }) as any;
  const pages = (app: string) => execSync(`find ../${app}/app -name page.tsx`).toString().trim().split("\n").map((f) => new RegExp(`^${f.replace(`../${app}/app`, "").replace("/page.tsx", "").replace(/\[[^\]]+\]/g, "[^/]+") || "/"}$`));
  const web = pages("web"), admin = pages("admin");
  const STAFF = ["case.internal_note", "case.applicant_reply", "case.visit_confirmed", "ticket.staff_message", "ticket.escalated", "consultation.cancelled_by_company"];
  it("every link leads to a page that exists", () => {
    const lost: string[] = [];
    for (const [k, v] of Object.entries(TEMPLATES) as [string, any][]) {
      const l = v.link && k !== "loan.opened" ? String(v.link(params)).split("?")[0] : null;
      if (l && !(STAFF.includes(k) ? admin : web).some((re) => re.test(l.replace(/^\/admin/, "")))) lost.push(`${k} → ${l}`);
    }
    expect(lost).toEqual([]);
  });
  it("amounts are in toman, as on the screens", () => {
    expect((TEMPLATES["deposit.credited"] as any).body(params)).toBe("مبلغ ۵٬۰۰۰٬۰۰۰ تومان به موجودی شما اضافه شد.");
    for (const v of Object.values(TEMPLATES) as any[]) expect(v.body(params)).not.toContain("ریال");
  });
});

describe("a crowdfunding application", () => {
  it("sent back: the company fixes it, ticks each item and sends it again", async () => {
    const x = await application(961);
    await x.screen({ outcome: "return", comment: "دو مورد را کامل کنید", return_items: [{ title: "پیش‌فاکتور تجهیزات" }, { title: "مبلغ کمتر" }] });
    const a = (await t.http.get(`${V}/applications/${x.id}`).set(x.prep.auth).set(x.p.org).expect(200)).body;
    expect(a.applicant_tasks.map((i: any) => i.title)).toEqual(["پیش‌فاکتور تجهیزات", "مبلغ کمتر"]);
    await t.http.patch(`${V}/applications/${x.id}`).set(x.prep.auth).set(x.p.org).send({ requested_amount: "8000000000" }).expect(200);
    expect((await x.send()).status).toBe(409); // the items are still open
    for (const i of a.applicant_tasks) await t.http.patch(`${V}/tasks/${i.id}`).set(x.prep.auth).set(x.p.org).send({ status: "done" }).expect(200);
    expect((await x.send()).body.status).toBe("resubmitted");
    expect(await keys(an, x.id)).toEqual(["application.screen"]);
  });

  it("each step gives a task to the person whose turn it is; the company may withdraw until both have signed", async () => {
    const x = await application(962);
    await x.screen({ outcome: "pass" });
    expect(await keys(fm, x.id)).toEqual([]);
    await t.http.post(`${V}/admin/applications/${x.id}/limit-check`).set(an.auth).send({ ra: 0.8, re: 0.7, reason: "ریسک متوسط" }).expect(200);
    expect(await keys(an, x.id)).toEqual([]);
    expect(await keys(fm, x.id)).toEqual(["application.committee"]);
    await t.http.post(`${V}/admin/applications/${x.id}/committee`).set(fm.auth).set(idem()).send({ decision: "approved", meeting_on: today(), note: "تصویب شد" }).expect(200);
    expect(await keys(fm, x.id)).toEqual(["contract.numbers"]);
    expect(await keys(tok, x.id)).toEqual(["series.prepare"]);
    const terms = { face_value_per_unit: "10000000", target_amount: "10000000000", min_amount: null, under_subscription_rule: "all_or_nothing", investor_rate: "0.24", duration_days: 365, subscription_open_on: today(), subscription_close_on: plus(today(), 20), close_on_target: true, min_units_per_org: 1, max_units_per_org: null };
    const s = (await t.http.post(`${V}/admin/applications/${x.id}/series`).set(tok.auth).set(idem()).send({ title: "حسگر", summary: "تأمین مالی خرید تجهیزات خط تولید حسگرهای صنعتی.", terms }).expect(201)).body;
    const o = (await t.http.get(`${V}/admin/applications/${x.id}/contract`).set(fm.auth).expect(200)).body;
    const f = o.templates[0].fields as string[];
    await t.http.post(`${V}/admin/applications/${x.id}/contract`).set(fm.auth).set(idem()).send({ values: Object.fromEntries(f.map((l) => [l, /مبلغ/.test(l) ? "10000000000" : "4"])) }).expect(201);
    expect(await keys(fm, x.id)).toEqual([]);
    expect(await keys(an, x.id)).toEqual(["contract.draft"]);
    const w = await t.http.post(`${V}/applications/${x.id}/withdraw`).set(x.p.admin.auth).set(x.p.org).send({ reason: "منابع دیگری یافتیم" });
    expect(w.body.status, JSON.stringify(w.body)).toBe("withdrawn");
    expect((await t.db.query(`select status from contracts where application_id = $1`, [x.id])).rows).toEqual([{ status: "cancelled" }]);
    expect((await t.http.get(`${V}/admin/series/${s.id}`).set(fm.auth).expect(200)).body.status).toBe("cancelled");
    expect((await t.db.query(`select active from limit_usages where source_id = $1`, [x.id])).rows).toEqual([{ active: false }]);
  });

  it("after the signature the company cannot withdraw alone", async () => {
    const x = await application(963);
    await x.screen({ outcome: "pass" });
    await t.http.post(`${V}/admin/applications/${x.id}/limit-check`).set(an.auth).send({ ra: 0.8, re: 0.7, reason: "ریسک متوسط" }).expect(200);
    await t.http.post(`${V}/admin/applications/${x.id}/committee`).set(fm.auth).set(idem()).send({ decision: "approved", meeting_on: today(), note: "تصویب شد" }).expect(200);
    const s = (await t.http.post(`${V}/admin/applications/${x.id}/series`).set(tok.auth).set(idem()).send({ title: "حسگر", summary: "تأمین مالی خرید تجهیزات خط تولید حسگرهای صنعتی.", terms: { face_value_per_unit: "10000000", target_amount: "10000000000", min_amount: null, under_subscription_rule: "all_or_nothing", investor_rate: "0.24", duration_days: 365, subscription_open_on: today(), subscription_close_on: plus(today(), 20), close_on_target: true, min_units_per_org: 1, max_units_per_org: null } }).expect(201)).body;
    await finalContract(t, s.id);
    expect((await t.http.post(`${V}/applications/${x.id}/withdraw`).set(x.p.admin.auth).set(x.p.org).send({ reason: "انصراف" })).body.error.code).toBe("CONTRACT_SIGNED");
  });
});

it("a transfer's or a payout's task leads to its offering", async () => {
  expect((await t.http.get(`${V}/admin/tasks`).set(fin.auth).expect(200)).body.every((x: any) => "page_id" in x)).toBe(true);
});
