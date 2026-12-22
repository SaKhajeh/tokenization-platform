import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, stepUp, Session, uploadDoc, grantCreditLimit, contractInput } from "./helpers.js";
import { VP_DOCS, addJalaliMonth } from "@tp/domain";

let t: TestApp;
let co: Session, an: Session, fm: Session, cm: Session, sa: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09355550001", "compliance_officer");
  an = await staff(t, "09355550002", "analyst");
  fm = await staff(t, "09355550003", "fund_manager");
  cm = await staff(t, "09355550004", "credit_manager");
  sa = await staff(t, "09355550005", "super_admin");
});
afterAll(async () => t.close());
const V = "/api/v1";
const B = (toman: number) => String(BigInt(toman) * 10n * 1_000_000_000n);
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const nidOf = async (orgId: string) => (await t.db.query(`select national_id from orgs where id = $1`, [orgId])).rows[0].national_id as string;

async function letterDoc() {
  const up = (await t.http.post(`${V}/admin/vp-letters/upload-url`).set(an.auth).send({ filename: "letter.pdf", mime: "application/pdf", size: 1000 }).expect(200)).body;
  t.storage.put(`platform/vp-letters/${up.document_id}`, 1000);
  await t.http.post(`${V}/admin/vp-letters/upload-complete`).set(an.auth).send({ document_id: up.document_id, sha256: "b".repeat(64) }).expect(200);
  return up.document_id as string;
}
const register = async (body: object) => t.http.post(`${V}/admin/vp-letters`).set(an.auth).set(idem()).send({ letter_no: "1234/ص/1405", letter_date: "2026-11-23", letter_document_id: await letterDoc(), ...body });
const registered = async (body: object) => { const r = await register(body); expect(r.status).toBe(201); return r.body; };
const mine = async (a: any) => (await t.http.get(`${V}/vp-letters`).set(a.admin.auth).set(a.org).expect(200)).body;
const job = async () => (await t.http.post(`${V}/admin/jobs/vp-deadlines/run`).set(sa.auth).expect(200)).body;
const staffPost = (s: Session, path: string, body: object) => t.http.post(`${V}/admin/${path}`).set(s.auth).set(idem()).send(body);

describe("VP letters (doc 09 S28)", () => {
  it("specified collateral: short case, improver within a month, then the request opens at the worksheet and skips the limit", async () => {
    const a = await approvedOrg(t, 801, { compliance: co });
    const b = await approvedOrg(t, 802, { compliance: co });
    const nid = await nidOf(a.orgId);
    expect((await t.http.post(`${V}/admin/vp-letters`).set(co.auth).set(idem()).send({})).status).toBe(403);
    const v = await registered({ national_id: nid, service: "growth", amount_rials: B(15), mode: "specified", improver_required: true, improver_note: "ضمانت بانکی معادل ۳۰٪ مبلغ" });
    expect((await register({ national_id: nid, service: "growth", amount_rials: B(1), mode: "limit", improver_required: false })).body.error.code).toBe("VP_LETTER_LIVE");
    // the company sees it (the other company does not); the letter opens for it
    let l = (await mine(a))[0];
    expect(l).toMatchObject({ id: v.id, status: "registered", can_start: false, improver_deadline: null, has_letter: true });
    expect(await mine(b)).toHaveLength(0);
    expect((await t.http.get(`${V}/vp-letters/${v.id}/letter/view`).set(a.admin.auth).set(a.org).expect(200)).body.url).toBeTruthy();
    expect((await t.http.get(`${V}/vp-letters/${v.id}/letter/view`).set(b.admin.auth).set(b.org)).status).toBe(404);
    // the short case: nine documents, sent with OTP by the approver; the improver clock starts
    const docs: Record<string, string> = {};
    for (const [k] of VP_DOCS) docs[k] = await uploadDoc(t, a.admin, a.orgId);
    const { account: _x, ...eight } = docs;
    await t.http.put(`${V}/vp-letters/${v.id}/short`).set(a.admin.auth).set(a.org).send({ docs: eight }).expect(200);
    const send = async () => {
      const su = await stepUp(t, a.admin, "POST", `${V}/vp-letters/${v.id}/short/submit`, {});
      return t.http.post(`${V}/vp-letters/${v.id}/short/submit`).set(a.admin.auth).set({ ...a.org, "x-step-up-token": su }).set(idem()).send({});
    };
    expect((await send()).body.error.code).toBe("SHORT_CASE_INCOMPLETE");
    expect((await t.http.put(`${V}/vp-letters/${v.id}/short`).set(a.admin.auth).set(a.org).send({ docs: { ...eight, account: await uploadDoc(t, b.admin, b.orgId) } })).body.error.code).toBe("DOCUMENT_INVALID");
    await t.http.put(`${V}/vp-letters/${v.id}/short`).set(a.admin.auth).set(a.org).send({ docs }).expect(200);
    expect((await send()).body.status).toBe("short_review");
    l = (await mine(a))[0];
    expect(l.improver_deadline).toBe(addJalaliMonth(today()));
    // the fund returns it, the company sends again, the fund approves
    expect((await staffPost(an, `vp-letters/${v.id}/short`, { decision: "return", note: "x" })).status).toBe(422);
    await staffPost(an, `vp-letters/${v.id}/short`, { decision: "return", note: "گواهی ثنا برای همه‌ی اعضا لازم است." }).expect(200);
    expect((await mine(a))[0]).toMatchObject({ status: "short_returned", short_note: "گواهی ثنا برای همه‌ی اعضا لازم است." });
    expect((await send()).body.status).toBe("short_review");
    expect((await t.http.get(`${V}/admin/vp-letters/${v.id}/files/${docs.sana}/view`).set(an.auth).expect(200)).body.url).toBeTruthy();
    await staffPost(an, `vp-letters/${v.id}/short`, { decision: "approve" }).expect(200);
    // not yet: the improver is required
    expect((await t.http.post(`${V}/vp-letters/${v.id}/start`).set(a.admin.auth).set(a.org).set(idem()).send({})).body.error.code).toBe("VP_NOT_READY");
    const imp = { name: "بانک نمونه", nid: "10100000001", kind: "bank", document_id: await uploadDoc(t, a.admin, a.orgId) };
    await t.http.post(`${V}/vp-letters/${v.id}/improver`).set(a.admin.auth).set(a.org).set(idem()).send(imp).expect(200);
    await staffPost(an, `vp-letters/${v.id}/improver`, { decision: "return", note: "تعهدنامه باید مهر بانک داشته باشد." }).expect(200);
    await t.http.post(`${V}/vp-letters/${v.id}/improver`).set(a.admin.auth).set(a.org).set(idem()).send(imp).expect(200);
    await staffPost(an, `vp-letters/${v.id}/improver`, { decision: "accept" }).expect(200);
    expect((await mine(a))[0].can_start).toBe(true);
    // the request opens at the worksheet with the letter's service and amount — no credit limit needed
    const st = (await t.http.post(`${V}/vp-letters/${v.id}/start`).set(a.admin.auth).set(a.org).set(idem()).send({}).expect(200)).body;
    const ws = (await t.http.get(`${V}/service-requests/${st.service_request_id}/worksheet`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(ws).toMatchObject({ status: "worksheet", letter_amount: B(15), vp: { mode: "specified" } });
    expect((await mine(a))[0].status).toBe("started");
    // the review skips the limit check and deducts nothing; above the free cap needs no Innovation Fund letter
    await t.db.query(`update service_requests set status = 'submitted', worksheet_amount = $2 where id = $1`, [st.service_request_id, B(15)]);
    const id = st.service_request_id;
    expect((await staffPost(an, `service-requests/${id}/screening`, { outcome: "pass" }).expect(200)).body.status).toBe("visit");
    await staffPost(an, `service-requests/${id}/visit`, { visit_date: today(), findings: "کارگاه فعال است و قرارداد در حال اجراست." }).expect(200);
    const s1 = (await t.db.query(`select status from service_requests where id = $1`, [id])).rows[0].status;
    if (s1 === "predefense") await staffPost(an, `service-requests/${id}/predefense`, { outcome: "pass", meeting_on: today() }).expect(200);
    const c = (await staffPost(fm, `service-requests/${id}/committee`, { decision: "approve", meeting_on: today(), approved_amount: B(15), contract: await contractInput(t, fm, id, B(15)), collateral: ["ضمانت‌نامه‌ی بانکی"], commitments: ["اصل نامه‌ی معاونت"] }).expect(200)).body;
    expect(c.status).toBe("contract_draft");
    // doc 10 C1: a VP facility's contract follows the letter (jo'ale with a guarantor unless the letter says otherwise)
    expect((await t.db.query(`select template from contracts where request_id = $1`, [id])).rows.map((r: any) => r.template)).toEqual(["vj"]);
    expect((await t.db.query(`select 1 from limit_usages where source_id = $1`, [id])).rows).toHaveLength(0);
  });

  it("fund limit: the improver clock starts with the limit; a missed deadline rejects the letter and opens the notice task", async () => {
    const a = await approvedOrg(t, 803, { compliance: co });
    const v = await registered({ national_id: await nidOf(a.orgId), service: "contract", amount_rials: B(5), mode: "limit", improver_required: true });
    expect((await t.http.put(`${V}/vp-letters/${v.id}/short`).set(a.admin.auth).set(a.org).send({ docs: {} })).body.error.code).toBe("NOT_SPECIFIED_MODE");
    expect((await job()).started).toBe(0);
    await grantCreditLimit(t, a.orgId, a.admin.userId);
    expect((await job()).started).toBe(1);
    expect((await mine(a))[0].improver_deadline).toBe(addJalaliMonth(today()));
    await t.db.query(`update vp_letters set improver_deadline = $2 where id = $1`, [v.id, "2026-01-01"]);
    expect((await job()).rejected).toBe(1);
    expect((await mine(a))[0]).toMatchObject({ status: "rejected", can_start: false });
    expect((await t.db.query(`select 1 from tasks where linked_type = 'vp_letter' and linked_id = $1 and workflow_key = 'vp.rejection_notice' and status = 'open'`, [v.id])).rows).toHaveLength(1);
    // the notice closes only when signed, sent and referenced
    expect((await staffPost(cm, `vp-letters/${v.id}/notice`, { signed: true, sent: false, ref: null }).expect(200)).body.notice.closed_at).toBeNull();
    expect((await staffPost(cm, `vp-letters/${v.id}/notice`, { signed: true, sent: true, ref: "۴۵۶۷/خ" }).expect(200)).body.notice.closed_at).toBeTruthy();
    expect((await t.db.query(`select 1 from tasks where linked_type = 'vp_letter' and linked_id = $1 and status = 'open'`, [v.id])).rows).toHaveLength(0);
    // a letter for a company not yet registered is matched when it registers (here: listed for staff with no name)
    const w = await registered({ national_id: "10999999999", service: "guarantee", amount_rials: B(2), mode: "specified", improver_required: false });
    expect((await t.http.get(`${V}/admin/vp-letters`).set(fm.auth)).body.find((x: any) => x.id === w.id).legal_name).toBeNull();
    await staffPost(an, `vp-letters/${w.id}/cancel`, { reason: "نامه از سوی معاونت اصلاح شد." }).expect(200);
  });
});
