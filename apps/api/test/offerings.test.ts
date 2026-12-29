import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, addMember, stepUp, Session, uploadDoc, grantCreditLimit, verifiedAccount, finalContract } from "./helpers.js";

let t: TestApp;
let co: Session, an: Session, fin: Session, fm: Session, tok: Session, tokFm: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09358880001", "compliance_officer");
  an = await staff(t, "09358880002", "analyst");
  fin = await staff(t, "09358880003", "finance_officer");
  fm = await staff(t, "09358880004", "fund_manager");
  tok = await staff(t, "09358880005", "tokenisation_officer");
  tokFm = await staff(t, "09358880006", "tokenisation_officer", "fund_manager");
});
afterAll(async () => t.close());

const V = "/api/v1";
const B = 1_000_000_000n;
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);

/** A crowdfunding application from a project company, through screening and the limit check (→ due diligence). */
async function inDueDiligence(n: number, amount: string) {
  const a = await approvedOrg(t, n, { compliance: co, crowdfunding: true });
  await grantCreditLimit(t, a.orgId, a.admin.userId);
  const prep = await addMember(t, a.admin, a.orgId, `0912444${String(n).padStart(4, "0")}`, "preparer");
  const ini = await t.http.post(`${V}/initiatives`).set(prep.auth).set(a.org).set(idem()).send({
    title: "خط تولید حسگرهای صنعتی", description: "راه‌اندازی خط تولید حسگرهای صنعتی؛ فاز اول نصب تجهیزات انجام شده است.",
    sector: "فناوری صنعتی", location: "تهران", started_on: plus(today(), -90),
    progress_summary: "نصب ۴۰٪ تجهیزات انجام شده و قرارداد فروش منعقد شده است.", evidence_doc_ids: [await uploadDoc(t, prep, a.orgId, "evidence")],
  }).expect(201);
  const app = await t.http.post(`${V}/applications`).set(prep.auth).set(a.org).set(idem()).send({
    initiative_id: ini.body.id, investment_type: "project_finance", requested_amount: amount, min_amount: null,
    proposed_rate: "0.24", proposed_duration_days: 365, proposed_rule: "all_or_nothing",
    use_of_funds: "خرید تجهیزات باقی‌مانده و سرمایه در گردش.", repayment_source: "قرارداد فروش با مشتری صنعتی.", proposed_guarantees: [], document_ids: [],
  }).expect(201);
  const id = app.body.id as string;
  await t.http.post(`${V}/applications/${id}/request-approval`).set(prep.auth).set(a.org).expect(200);
  const sp = `${V}/applications/${id}/submit`;
  const su = await stepUp(t, a.admin, "POST", sp, {});
  await t.http.post(sp).set(a.admin.auth).set({ ...a.org, "x-step-up-token": su }).set(idem()).send({}).expect(200);
  await t.http.post(`${V}/admin/applications/${id}/start-screening`).set(an.auth).expect(200);
  await t.http.post(`${V}/admin/applications/${id}/screening`).set(an.auth).send({ checklist: [{ item: "کامل", ok: true }], outcome: "pass" }).expect(200);
  const chk = await t.http.post(`${V}/admin/applications/${id}/limit-check`).set(an.auth).send({ ra: 0.8, re: 0.7, reason: "ریسک فنی متوسط؛ بازار تضمین‌شده" }).expect(200);
  expect(chk.body.fits).toBe(true);
  return { ...a, appId: id };
}

/** A company with `amount` rials in its wallet from a real deposit. */
async function investor(n: number, amount: bigint, extra?: string) {
  const a = await approvedOrg(t, n, { compliance: co });
  const acct = await verifiedAccount(t, a.admin, a.orgId, a.nationalId, `01700000000000000000${String(n).slice(-2)}`);
  const ins = await t.http.get(`${V}/deposit-instructions`).set(a.admin.auth).set(a.org).expect(200);
  t.cobank.deposit({ payId: ins.body.payment_id, amount, sourceIban: acct.iban });
  await t.http.post(`${V}/admin/deposits/poll`).set(fin.auth).expect(200);
  const prep = extra ? await addMember(t, a.admin, a.orgId, extra, "preparer") : null;
  return { ...a, prep };
}
const bal = async (x: any) => (await t.http.get(`${V}/balances`).set(x.admin.auth).set(x.org).expect(200)).body;

const terms = (o: Partial<Record<string, unknown>> = {}) => ({
  face_value_per_unit: "10000000", target_amount: String(10n * B), min_amount: null, under_subscription_rule: "all_or_nothing",
  investor_rate: "0.24", duration_days: 365, subscription_open_on: today(), subscription_close_on: plus(today(), 20),
  close_on_target: true, min_units_per_org: 10, max_units_per_org: 800, ...o,
});
const seriesBody = (o = {}) => ({ title: "حسگرهای صنعتی — مرحله‌ی دوم", summary: "تأمین مالی خرید تجهیزات خط تولید حسگرهای صنعتی؛ بازپرداخت از قرارداد فروش با مشتری صنعتی.", terms: terms(o) });

async function approve(x: any, id: string, status?: number) {
  const path = `${V}/subscriptions/${id}/approve`;
  const su = await stepUp(t, x.admin, "POST", path, {});
  const r = await t.http.post(path).set(x.admin.auth).set({ ...x.org, "x-step-up-token": su }).set(idem()).send({});
  if (status !== undefined) expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r;
}

describe("crowdfunding offerings (doc 09 S14–S16)", () => {
  it("committee → terms → publish (maker–checker) → subscriptions reserve wallet money → target closes it", async () => {
    const p = await inDueDiligence(501, String(10n * B));
    // committee: fund manager; approval deducts from the limit
    const bad = await t.http.post(`${V}/admin/applications/${p.appId}/committee`).set(fm.auth).set(idem()).send({ decision: "approved", meeting_on: plus(today(), 2), note: "تصویب در جلسه" });
    expect(bad.body.error.code).toBe("MEETING_IN_FUTURE");
    expect((await t.http.post(`${V}/admin/applications/${p.appId}/committee`).set(fm.auth).set(idem()).send({ decision: "approved", meeting_on: today(), note: "تصویب در جلسه‌ی کمیته" }).expect(200)).body.status).toBe("approved");
    expect((await t.db.query(`select amount_rials::text as a from limit_usages where source_type = 'application' and source_id = $1 and active`, [p.appId])).rows[0].a).toBe(String(10n * B));

    // terms: the officer; problems are reported together
    const wrong = await t.http.post(`${V}/admin/applications/${p.appId}/series`).set(tok.auth).set(idem()).send(seriesBody({ target_amount: String(11n * B), investor_rate: ".000000" }));
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.details.problems.map((x: any) => x.field)).toEqual(expect.arrayContaining(["target_amount", "investor_rate"]));
    const s = (await t.http.post(`${V}/admin/applications/${p.appId}/series`).set(tokFm.auth).set(idem()).send(seriesBody()).expect(201)).body;
    expect(s.series_code).toMatch(/^TP14\d{2}-\d{3}$/);
    expect(s.application_status).toBe("terms_negotiation");
    await t.http.post(`${V}/admin/series/${s.id}/submit`).set(tok.auth).set(idem()).send({}).expect(200);
    // the preparer (also a fund manager) cannot publish; the fund manager can return it, then publish
    expect((await t.http.post(`${V}/admin/series/${s.id}/publish`).set(tokFm.auth).set(idem()).send({})).body.error.code).toBe("MAKER_CHECKER");
    await t.http.post(`${V}/admin/series/${s.id}/return`).set(fm.auth).set(idem()).send({ note: "دوره‌ی پذیره‌نویسی کوتاه‌تر شود" }).expect(200);
    await t.http.patch(`${V}/admin/series/${s.id}`).set(tok.auth).send(seriesBody({ subscription_close_on: plus(today(), 14) })).expect(200);
    await t.http.post(`${V}/admin/series/${s.id}/submit`).set(tok.auth).set(idem()).send({}).expect(200);
    // no publishing before the company's contract is signed in person
    expect((await t.http.post(`${V}/admin/series/${s.id}/publish`).set(fm.auth).set(idem()).send({})).body.error.code).toBe("CONTRACT_NOT_FINAL");
    await finalContract(t, s.id);
    const pubd = (await t.http.post(`${V}/admin/series/${s.id}/publish`).set(fm.auth).set(idem()).send({}).expect(200)).body;
    expect(pubd.status).toBe("subscription_open");
    expect(pubd.application_status).toBe("handed_to_tokenisation");

    // any verified company sees it; the project company sees it but cannot subscribe
    const i1 = await investor(511, 9n * B, "09124445511");
    const i2 = await investor(512, 3n * B);
    const list = (await t.http.get(`${V}/opportunities`).set(i1.admin.auth).set(i1.org).expect(200)).body;
    const o = list.find((x: any) => x.series_code === s.series_code);
    expect(o).toMatchObject({ status: "subscription_open", window_open: true, investor_rate: "0.24", total_units: "1000", remaining_units: "1000", raised_amount: "0", own: false });
    const own = (await t.http.get(`${V}/opportunities/${s.series_code}`).set(p.admin.auth).set(p.org).expect(200)).body;
    expect(own.own).toBe(true);
    const q0 = (await t.http.post(`${V}/subscriptions/quote`).set(p.admin.auth).set(p.org).send({ series_code: s.series_code, units: "10" }).expect(200)).body;
    expect(q0.errors).toContain("OWN_PROJECT");

    // quote: rules and expected return
    const q1 = (await t.http.post(`${V}/subscriptions/quote`).set(i1.admin.auth).set(i1.org).send({ series_code: s.series_code, units: "1000" }).expect(200)).body;
    expect(q1.errors).toEqual(expect.arrayContaining(["ABOVE_MAX_UNITS", "INSUFFICIENT_BALANCE"]));
    const sub = (body: any, who: any, as = who.admin) => t.http.post(`${V}/subscriptions`).set(as.auth).set(who.org).set(idem()).send({ series_code: s.series_code, terms_hash: o.terms_hash, accept_terms: true, accept_risk: true, ...body });
    expect((await sub({ units: "5" }, i1)).body.error.details.errors).toEqual(["BELOW_MIN_UNITS"]);
    expect((await sub({ units: "100", accept_risk: false }, i1)).body.error.code).toBe("CONSENTS_MISSING");
    // the investor reads that the fund owes it; nothing about the company's own contract is sent to it
    const said = JSON.stringify(o);
    expect(said).toContain("این تعهد بر عهده‌ی خود صندوق است");
    expect(said).toContain("تفاوت این دو درآمد صندوق است");
    for (const k of ["company_debt", "fund_income", "contract_no", "collateral", "plan", "CT-T-", String((10n * B * 127n) / 100n)]) expect(said).not.toContain(k);
    expect((await t.http.get(`${V}/admin/series/${s.id}`).set(fm.auth).expect(200)).body.company_debt).toMatchObject({ company: String((10n * B * 127n) / 100n), after_maturity: false });
    expect((await sub({ units: "100", terms_hash: "0xabcdef0123" }, i1)).body.error.code).toBe("TERMS_CHANGED");

    // maker–checker: the preparer asks, the admin approves with step-up; money moves to reserved
    const x1 = (await sub({ units: "700" }, i1, i1.prep).expect(201)).body;
    expect(x1.status).toBe("pending_approval");
    expect((await sub({ units: "50" }, i1)).body.error.code).toBe("SUBSCRIPTION_EXISTS");
    expect((await bal(i1)).available).toBe(String(9n * B));
    const r1 = (await approve(i1, x1.id, 200)).body;
    expect(r1.status).toBe("reserved");
    expect(await bal(i1)).toMatchObject({ available: String(2n * B) });
    // isolation: another company can neither see nor touch it
    expect((await t.http.post(`${V}/subscriptions/${x1.id}/cancel`).set(i2.admin.auth).set(i2.org).set(idem()).send({})).status).toBe(404);
    expect((await t.http.get(`${V}/subscriptions`).set(i2.admin.auth).set(i2.org).expect(200)).body).toEqual([]);

    // cancel during the window returns the money; subscribe again
    await t.http.post(`${V}/subscriptions/${x1.id}/cancel`).set(i1.admin.auth).set(i1.org).set(idem()).send({}).expect(200);
    expect((await bal(i1)).available).toBe(String(9n * B));
    const x1b = (await sub({ units: "750" }, i1).expect(201)).body;
    expect((await approve(i1, x1b.id)).body.error.code).toBe("MAKER_CHECKER"); // the org has a preparer: not single-user
    await t.http.post(`${V}/subscriptions/${x1b.id}/cancel`).set(i1.admin.auth).set(i1.org).set(idem()).send({}).expect(200);
    const x1c = (await sub({ units: "750" }, i1, i1.prep).expect(201)).body;
    await approve(i1, x1c.id, 200);

    // a single-user company approves its own; capacity is first come, first served
    expect((await sub({ units: "260" }, i2)).body.error.details.errors).toEqual(["CAPACITY_EXCEEDED"]);
    const x2b = (await sub({ units: "250" }, i2).expect(201)).body;
    expect((await approve(i2, x2b.id, 200)).body.status).toBe("reserved");

    // the target is reached → the window closes and waits for issuance
    const st = (await t.http.get(`${V}/admin/series/${s.id}`).set(fm.auth).expect(200)).body;
    expect(st.status).toBe("subscription_closed");
    expect(st.raised_amount).toBe(String(10n * B));
    expect(st.close_result).toMatchObject({ action: "issue", issued_units: "1000", fully_funded: true });
    expect(st.subscriptions.filter((x: any) => x.status === "reserved").length).toBe(2);
    expect((await t.db.query(`select 1 from tasks where linked_type = 'series' and linked_id = $1 and status <> 'done'`, [s.id])).rows.length).toBe(1);
    // the project company sees the amount raised, never who subscribed (D16)
    const mine = (await t.http.get(`${V}/opportunities/${s.series_code}`).set(p.admin.auth).set(p.org).expect(200)).body;
    expect(mine.raised_amount).toBe(String(10n * B));
    expect(JSON.stringify(mine)).not.toContain(i1.orgId);
    expect((await t.http.post(`${V}/subscriptions/${x2b.id}/cancel`).set(i2.admin.auth).set(i2.org).set(idem()).send({})).status).toBe(409);
    const my = (await t.http.get(`${V}/subscriptions`).set(i1.admin.auth).set(i1.org).expect(200)).body;
    expect(my.map((x: any) => x.status)).toEqual(["reserved", "cancelled", "cancelled"]);
  });

  it("under-subscribed all-or-nothing offerings release every reservation at close; the fund manager can withdraw an open one", async () => {
    const p = await inDueDiligence(502, String(10n * B));
    await t.http.post(`${V}/admin/applications/${p.appId}/committee`).set(fm.auth).set(idem()).send({ decision: "approved_with_conditions", meeting_on: today(), note: "تصویب مشروط", conditions: "ارائه‌ی بیمه‌نامه‌ی تجهیزات" }).expect(200);
    const s = (await t.http.post(`${V}/admin/applications/${p.appId}/series`).set(tok.auth).set(idem()).send(seriesBody({ subscription_close_on: plus(today(), 3) })).expect(201)).body;
    await t.http.post(`${V}/admin/series/${s.id}/submit`).set(tok.auth).set(idem()).send({}).expect(200);
    await finalContract(t, s.id);
    await t.http.post(`${V}/admin/series/${s.id}/publish`).set(fm.auth).set(idem()).send({}).expect(200);
    const i3 = await investor(513, 2n * B);
    const o = (await t.http.get(`${V}/opportunities/${s.series_code}`).set(i3.admin.auth).set(i3.org).expect(200)).body;
    const x = (await t.http.post(`${V}/subscriptions`).set(i3.admin.auth).set(i3.org).set(idem()).send({ series_code: s.series_code, units: "100", terms_hash: o.terms_hash, accept_terms: true, accept_risk: true }).expect(201)).body;
    await approve(i3, x.id, 200);
    expect((await bal(i3)).available).toBe(String(1n * B));
    // the window ends: the worker closes it; 1 of 10 billion raised → cancelled, money back
    await t.db.query(`update series set terms = jsonb_set(terms, '{subscription_close_on}', to_jsonb($2::text)) where id = $1`, [s.id, plus(today(), -1)]);
    const app = t.app.get((await import("../src/offerings/offerings.service.js")).OfferingsService);
    expect(await app.closeDue()).toMatchObject({ closed: 1 });
    const st = (await t.http.get(`${V}/admin/series/${s.id}`).set(fm.auth).expect(200)).body;
    expect(st.status).toBe("cancelled");
    expect(st.close_result).toMatchObject({ action: "cancel", reason: "below_target" });
    expect((await bal(i3)).available).toBe(String(2n * B));
    expect((await t.http.get(`${V}/subscriptions`).set(i3.admin.auth).set(i3.org)).body[0].status).toBe("released");

    // withdrawing an open offering
    const p2 = await inDueDiligence(503, String(5n * B));
    await t.http.post(`${V}/admin/applications/${p2.appId}/committee`).set(fm.auth).set(idem()).send({ decision: "approved", meeting_on: today(), note: "تصویب" }).expect(200);
    const s2 = (await t.http.post(`${V}/admin/applications/${p2.appId}/series`).set(tok.auth).set(idem()).send(seriesBody({ target_amount: String(5n * B) })).expect(201)).body;
    await t.http.post(`${V}/admin/series/${s2.id}/submit`).set(tok.auth).set(idem()).send({}).expect(200);
    await finalContract(t, s2.id);
    await t.http.post(`${V}/admin/series/${s2.id}/publish`).set(fm.auth).set(idem()).send({}).expect(200);
    const o2 = (await t.http.get(`${V}/opportunities/${s2.series_code}`).set(i3.admin.auth).set(i3.org).expect(200)).body;
    const y = (await t.http.post(`${V}/subscriptions`).set(i3.admin.auth).set(i3.org).set(idem()).send({ series_code: s2.series_code, units: "50", terms_hash: o2.terms_hash, accept_terms: true, accept_risk: true }).expect(201)).body;
    await approve(i3, y.id, 200);
    await t.http.post(`${V}/admin/series/${s2.id}/cancel`).set(fm.auth).set(idem()).send({ reason: "تغییر شرایط بازار" }).expect(200);
    // doc 10 C28: the application waits for the fund manager; a new offering keeps the signed contract, closing frees the limit
    const appOf = async (id: string) => (await t.http.get(`${V}/admin/applications/${id}`).set(fm.auth).expect(200)).body.status;
    const after = (id: string, who: Session, body: object) => t.http.post(`${V}/admin/applications/${id}/after-offering`).set(who.auth).set(idem()).send(body);
    const holds = async (id: string) => (await t.db.query(`select count(*)::int as n from limit_usages where source_id = $1 and active`, [id])).rows[0].n;
    expect([await appOf(p.appId), await appOf(p2.appId)]).toEqual(["offering_failed", "offering_failed"]);
    expect((await t.db.query(`select assignee_role as r from tasks where linked_id = $1 and workflow_key = 'application.reoffer' and status = 'open'`, [p2.appId])).rows).toEqual([{ r: "fund_manager" }]);
    expect((await after(p2.appId, tok, { action: "again", reason: "بازار بهتر شد" })).status).toBe(403);
    expect((await after(p2.appId, fm, { action: "again", reason: "بازار بهتر شد" }).expect(200)).body.status).toBe("approved");
    expect(await holds(p2.appId)).toBe(1);
    const s3 = (await t.http.post(`${V}/admin/applications/${p2.appId}/series`).set(tok.auth).set(idem()).send(seriesBody({ target_amount: String(5n * B) })).expect(201)).body;
    expect(s3.series_code).not.toBe(s2.series_code);
    await t.http.post(`${V}/admin/series/${s3.id}/submit`).set(tok.auth).set(idem()).send({}).expect(200);
    await t.http.post(`${V}/admin/series/${s3.id}/publish`).set(fm.auth).set(idem()).send({}).expect(200); // the same contract
    expect((await after(p.appId, fm, { action: "close", reason: "سرمایه‌گذار کافی نبود" }).expect(200)).body.status).toBe("closed");
    expect(await holds(p.appId)).toBe(0);
    expect((await t.db.query(`select status from contracts where application_id = $1`, [p.appId])).rows).toEqual([{ status: "cancelled" }]);
    expect((await bal(i3)).available).toBe(String(2n * B));
  });

  it("a rejected committee decision ends the application and holds nothing", async () => {
    const p = await inDueDiligence(504, String(4n * B));
    expect((await t.http.post(`${V}/admin/applications/${p.appId}/committee`).set(tok.auth).set(idem()).send({ decision: "rejected", meeting_on: today(), note: "رد" })).status).toBe(403);
    await t.http.post(`${V}/admin/applications/${p.appId}/committee`).set(fm.auth).set(idem()).send({ decision: "rejected", meeting_on: today(), note: "ریسک بازار بالا" }).expect(200);
    expect((await t.db.query(`select 1 from limit_usages where source_id = $1`, [p.appId])).rows.length).toBe(0);
    expect((await t.http.post(`${V}/admin/applications/${p.appId}/series`).set(tok.auth).set(idem()).send(seriesBody())).body.error.code).toBe("WRONG_STATE");
  });
});
