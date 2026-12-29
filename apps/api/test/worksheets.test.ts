import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, addMember, stepUp, Session, uploadDoc, grantCreditLimit, signedLetter, contractInput } from "./helpers.js";

let t: TestApp;
let co: Session, an: Session, fm: Session, cm: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09354440001", "compliance_officer");
  an = await staff(t, "09354440002", "analyst");
  fm = await staff(t, "09354440003", "fund_manager");
  cm = await staff(t, "09354440004", "credit_manager");
});
afterAll(async () => t.close());

const V = "/api/v1";
const B = (toman: number) => String(BigInt(toman) * 10n * 1_000_000_000n); // billion toman → rials
const CEIL = { guarantee: { cheque: B(30), mortgage_2: B(45), mortgage_1: B(75) }, facility: { cheque: B(8), mortgage_2: B(12), mortgage_1: B(20) } };
const limit = (orgId: string, userId: string) => grantCreditLimit(t, orgId, userId, undefined, undefined, undefined, undefined, CEIL);
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
async function signed(s: Session, org: any, path: string) {
  const su = await stepUp(t, s, "POST", path, {});
  return t.http.post(path).set(s.auth).set({ ...org, "x-step-up-token": su }).set(idem()).send({});
}
const put = (s: Session, org: any, id: string, w: object) => t.http.put(`${V}/service-requests/${id}/worksheet`).set(s.auth).set(org).send({ worksheet: w });
const staffPost = (s: Session, id: string, what: string, body: object) => t.http.post(`${V}/admin/service-requests/${id}/${what}`).set(s.auth).set(idem()).send(body);

/** A company with a credit limit and a signed guarantee letter that went straight to the worksheet. */
async function withWorksheet(n: number, amount: string) {
  const a = await approvedOrg(t, n, { compliance: co });
  await limit(a.orgId, a.admin.userId);
  const prep = await addMember(t, a.admin, a.orgId, `0912333${String(n).padStart(4, "0")}`, "preparer");
  const r = await signedLetter(t, a.admin, a.org, "guarantee", amount);
  expect(r.status).toBe("worksheet");
  return { ...a, prep, id: r.id as string };
}

const guarantee = (doc: string, over: object = {}) => ({
  contactName: "مریم رابط", contactMobile: "09121112233", companyPhone: "02188776655", repName: "علی نماینده", repNc: "0012345678",
  gType: "performance", gAmount: B(1), gMonths: "12", project: "حسن انجام تعهدات قرارداد پالایشگاه", contractNo: "PR-1405-77", contractAmount: B(10), changePct: "25",
  beneficiary: "شرکت پالایش نفت", benNid: "10101234567", benKind: "gov", benPhone: "02166554433", feeMode: "fee", docs: { gContract: doc }, ...over,
});

describe("worksheets and their review (doc 09 S21–S24)", () => {
  it("guarantee: fill, send with OTP, return and fix, review stages, committee, commitments, contract", async () => {
    const a = await withWorksheet(611, B(2));
    const b = await approvedOrg(t, 612, { compliance: co });
    const doc = await uploadDoc(t, a.prep, a.orgId);
    // isolation; another company's document is refused
    expect((await t.http.get(`${V}/service-requests/${a.id}/worksheet`).set(b.admin.auth).set(b.org)).status).toBe(404);
    const foreign = await uploadDoc(t, b.admin, b.orgId);
    expect((await put(a.prep, a.org, a.id, guarantee(foreign))).body.error.code).toBe("DOCUMENT_INVALID");
    // a partial draft saves; what is missing is listed
    const draft = (await put(a.prep, a.org, a.id, { contactName: "مریم رابط", gType: "bid" }).expect(200)).body;
    expect(draft.missing.map((m: any) => m.key)).toEqual(expect.arrayContaining(["repNc", "gAmount", "beneficiary", "doc.gContract"]));
    expect(draft.missing.map((m: any) => m.key)).not.toContain("contractNo"); // a bid has no contract yet
    // the preparer cannot send; the approver sends with OTP; it must be complete and within the letter
    expect((await t.http.post(`${V}/service-requests/${a.id}/submit`).set(a.prep.auth).set(a.org).set(idem()).send({})).status).toBe(403);
    expect((await signed(a.admin, a.org, `${V}/service-requests/${a.id}/submit`)).body.error.code).toBe("WORKSHEET_INCOMPLETE");
    await put(a.prep, a.org, a.id, guarantee(doc, { gAmount: B(3) })).expect(200);
    expect((await signed(a.admin, a.org, `${V}/service-requests/${a.id}/submit`)).body.error.code).toBe("AMOUNT_ABOVE_LETTER");
    const ok = (await put(a.prep, a.org, a.id, guarantee(doc)).expect(200)).body;
    expect(ok).toMatchObject({ amount: B(1), missing: [] });
    expect((await signed(a.admin, a.org, `${V}/service-requests/${a.id}/submit`)).body.status).toBe("submitted");
    expect((await put(a.prep, a.org, a.id, guarantee(doc))).body.error.code).toBe("WRONG_STATE");

    // screening returns it with an item; unchanged it cannot go back; fixed it can
    expect((await staffPost(an, a.id, "screening", { outcome: "return", issues: [] })).body.error.code).toBe("ISSUES_REQUIRED");
    await staffPost(an, a.id, "screening", { outcome: "return", issues: [{ key: "benPhone", msg: "شماره‌ی رابط کارفرما نادرست است." }] }).expect(200);
    const back = (await t.http.get(`${V}/service-requests/${a.id}/worksheet`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(back).toMatchObject({ status: "returned", issues: [{ key: "benPhone", done: false }] });
    expect((await signed(a.admin, a.org, `${V}/service-requests/${a.id}/submit`)).body.error.code).toBe("NOT_CHANGED");
    await new Promise((r) => setTimeout(r, 15));
    await put(a.prep, a.org, a.id, guarantee(doc, { benPhone: "02166554400" })).expect(200);
    expect((await signed(a.admin, a.org, `${V}/service-requests/${a.id}/submit`)).body.status).toBe("submitted");
    await staffPost(an, a.id, "screening", { outcome: "pass" }).expect(200);

    // limit check (coefficients stay with the fund, D3), visit (no recent case visit to reuse → a new one)
    const lc = (await staffPost(an, a.id, "limit-check", { ra: 0.8, re: 0.7, reason: "قرارداد با کارفرمای دولتی معتبر" }).expect(200)).body;
    expect(lc).toMatchObject({ fits: true, status: "visit" });
    expect((await staffPost(an, a.id, "visit", { reuse: true })).body.error.code).toBe("NO_RECENT_VISIT");
    expect((await staffPost(an, a.id, "visit", { visit_date: today(), findings: "محل و قرارداد بازدید شد؛ مطابق اظهارات." }).expect(200)).body.status).toBe("committee"); // no pre-defense for a guarantee

    // committee: approved amount ≤ request; the collateral and commitments; deducted from the limit
    expect((await staffPost(an, a.id, "committee", { decision: "approve", meeting_on: today(), approved_amount: B(1) })).status).toBe(403);
    expect((await staffPost(fm, a.id, "committee", { decision: "approve", meeting_on: today(), approved_amount: B(2) })).body.error.code).toBe("APPROVED_ABOVE_REQUEST");
    await staffPost(fm, a.id, "committee", { decision: "approve", meeting_on: today(), approved_amount: String(BigInt(B(1)) - 1_000_000_000n), contract: await contractInput(t, fm, a.id, B(1)), collateral: ["چک به مبلغ ضمانت‌نامه", "سفته"], commitments: ["تحویل اصل قرارداد", "پرداخت ودیعه پیش از صدور"] }).expect(200);
    const view = (await t.http.get(`${V}/service-requests/${a.id}/worksheet`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(view.status).toBe("contract_draft"); // doc 10 C4: the contract tail follows the committee
    expect(view.outcome.committee).toMatchObject({ decision: "approve", collateral: ["چک به مبلغ ضمانت‌نامه", "سفته"], commitments: ["تحویل اصل قرارداد", "پرداخت ودیعه پیش از صدور"] });
    expect(JSON.stringify(view)).not.toMatch(/"r[ae]":|[^\d:]0\.7/); // no coefficients for the company
    expect((await t.db.query(`select amount_rials::text as a from limit_usages where source_type = 'service_request' and source_id = $1 and active`, [a.id])).rows[0].a).toBe(String(BigInt(B(1)) - 1_000_000_000n));
    const cs = (await t.http.get(`${V}/admin/service-requests/${a.id}/contracts`).set(an.auth).expect(200)).body.contracts;
    expect(cs.map((c: any) => c.template)).toEqual(["gs"]);
    // a request already at the commitments step (before doc 10) finishes the old way: OTP, then the contract in person
    await t.db.query(`update service_requests set status = 'commitments' where id = $1`, [a.id]);
    expect((await signed(a.admin, a.org, `${V}/service-requests/${a.id}/commitments/sign`)).body.status).toBe("contract");
    await staffPost(cm, a.id, "complete", {}).expect(200);
    const ev = (await t.http.get(`${V}/admin/service-requests/${a.id}`).set(cm.auth).expect(200)).body;
    expect(ev.status).toBe("completed");
    // the reviewer opens the worksheet's documents (logged); a document outside the worksheet is refused
    expect(ev.files[doc].filename).toBeTruthy();
    expect((await t.http.get(`${V}/admin/service-requests/${a.id}/files/${doc}/view`).set(an.auth).expect(200)).body.url).toBeTruthy();
    expect((await t.http.get(`${V}/admin/service-requests/${a.id}/files/${foreign}/view`).set(an.auth)).status).toBe(404);
    expect((await t.http.get(`${V}/admin/service-requests/${a.id}/files/${doc}/view`).set(a.admin.auth)).status).toBe(403);
    expect(ev.events.map((e: any) => e.to_status)).toEqual(["letter", "worksheet", "submitted", "screening", "returned", "submitted", "screening", "limitcheck", "visit", "committee", "contract_draft", "contract", "completed"]);
    // a new guarantee request is possible again once this one is at the contract stage
    expect((await t.http.post(`${V}/service-requests`).set(a.admin.auth).set(a.org).set(idem()).send({ service: "guarantee" })).status).toBe(201);
  });

  it("a recent case visit may be reused (D2); rejection at screening ends it", async () => {
    const a = await withWorksheet(621, B(2));
    const doc = await uploadDoc(t, a.prep, a.orgId);
    await put(a.prep, a.org, a.id, guarantee(doc)).expect(200);
    await signed(a.admin, a.org, `${V}/service-requests/${a.id}/submit`);
    await staffPost(an, a.id, "screening", { outcome: "pass" }).expect(200);
    await staffPost(an, a.id, "limit-check", { ra: 0.8, re: 0.7, reason: "قرارداد معتبر" }).expect(200);
    const caseId = (await t.db.query(`select id from cases where org_id = $1`, [a.orgId])).rows[0].id;
    await t.db.query(`insert into case_visits (id, case_id, state, visit_date, visit_time, visitor_id, proposed_by, done_at) values (gen_random_uuid(), $1, 'done', $2, '10:00', $3, $3, now())`, [caseId, today(), an.userId]);
    await staffPost(an, a.id, "visit", { reuse: true }).expect(200);
    expect((await t.http.get(`${V}/service-requests/${a.id}/worksheet`).set(a.admin.auth).set(a.org)).body.outcome.visit).toMatchObject({ reused: true, date: today() });
    // ending a request with a reason is possible only at the limit check or the visit
    expect((await staffPost(an, a.id, "reject", { reason: "طرح با حد شرکت نمی‌خواند." })).body.error.code).toBe("WRONG_STATE");

    const r2 = await withWorksheet(622, B(2));
    const d2 = await uploadDoc(t, r2.prep, r2.orgId);
    await put(r2.prep, r2.org, r2.id, guarantee(d2)).expect(200);
    await signed(r2.admin, r2.org, `${V}/service-requests/${r2.id}/submit`);
    expect((await staffPost(an, r2.id, "screening", { outcome: "reject", note: "x" })).body.error.code).toBe("REASON_REQUIRED");
    expect((await staffPost(an, r2.id, "screening", { outcome: "reject", note: "موضوع ضمانت‌نامه در حوزه‌ی صندوق نیست." }).expect(200)).body.status).toBe("rejected");

    const r3 = await withWorksheet(623, B(2));
    const d3 = await uploadDoc(t, r3.prep, r3.orgId);
    await put(r3.prep, r3.org, r3.id, guarantee(d3)).expect(200);
    await signed(r3.admin, r3.org, `${V}/service-requests/${r3.id}/submit`);
    await staffPost(an, r3.id, "screening", { outcome: "pass" }).expect(200);
    expect((await staffPost(an, r3.id, "reject", { reason: "طرح با حد شرکت نمی‌خواند." }).expect(200)).body.status).toBe("rejected");
  });

  it("facility: Ghazal-opened growth route; amount above the free cap needs the Innovation Fund; leasing needs the buyer's limit", async () => {
    const a = await approvedOrg(t, 631, { compliance: co });
    await limit(a.orgId, a.admin.userId);
    const i = (await t.http.post(`${V}/service-inquiry`).set(a.admin.auth).set(a.org).set(idem()).send({ request_text: "احتراماً خواهشمند است اطلاعات شرکت در سامانه‌ی غزال بررسی و خدمات قابل دریافت تعیین شود.", interests: ["growth", "leasing"], ghazal_up_to_date: true, consent: true }).expect(201)).body;
    await t.http.post(`${V}/admin/service-inquiries/${i.id}/ghazal`).set(an.auth).set(idem()).send({ kb: "دانش‌بنیان", products: "حسگر", stage: "تولید و فروش" }).expect(200);
    await t.http.post(`${V}/admin/service-inquiries/${i.id}/decision`).set(an.auth).set(idem()).send({ decision: "open", opened: { growth: { on: true, max_rials: B(8) }, leasing: { on: true, max_rials: B(8) } }, message: "دو خدمت باز است." }).expect(200);
    const r = await signedLetter(t, a.admin, a.org, "growth", B(3));
    expect(r.status).toBe("worksheet");
    const doc = await uploadDoc(t, a.admin, a.orgId);
    const docs = Object.fromEntries(["costTables", "prodPlan", "supervision", "sitePhoto", "productPhoto"].map((k) => [k, doc]));
    const w = { project: "افزایش تولید حسگر", product: "حسگر دما", ghazal: "yes", site: "تهران، شهرک صنعتی", capacity: "۲۰۰ دستگاه در ماه", prodFrom: "200", prodTo: "600", prodUnit: "دستگاه در ماه",
      costs: { P3: { total: B(2), own: "0" }, P6: { total: B(1), own: "0" } }, pre: { goal: "افزایش تولید", need: "فروش و اشتغال", out: "۶۰۰ دستگاه" }, docs };
    const saved = (await put(a.admin, a.org, r.id, w).expect(200)).body;
    expect(saved).toMatchObject({ amount: B(3), missing: [] });
    expect((await signed(a.admin, a.org, `${V}/service-requests/${r.id}/submit`)).body.status).toBe("submitted");
    await staffPost(an, r.id, "screening", { outcome: "pass" }).expect(200);
    await staffPost(an, r.id, "limit-check", { ra: 0.8, re: 0.7, reason: "طرح در حوزه‌ی تولید فعلی" }).expect(200);
    expect((await staffPost(an, r.id, "visit", { visit_date: today(), findings: "خط تولید فعال است." }).expect(200)).body.status).toBe("predefense");
    await staffPost(an, r.id, "predefense", { outcome: "pass", meeting_on: today() }).expect(200);
    // 3 bn toman > the free cap of working capital (2 bn) → the Innovation Fund's approval
    await staffPost(fm, r.id, "committee", { decision: "approve", meeting_on: today(), approved_amount: B(3), contract: await contractInput(t, fm, r.id, B(1)), collateral: ["وثیقه‌ی ملکی درجه ۱"], commitments: ["گزارش ماهانه‌ی مصرف"] }).expect(200);
    expect((await t.http.get(`${V}/service-requests/${r.id}/worksheet`).set(a.admin.auth).set(a.org)).body.status).toBe("innov");
    await staffPost(cm, r.id, "innov", { approved: true, letter_no: "ص ن/۱۴۰۵/۱۲۳" }).expect(200);
    expect((await t.http.get(`${V}/service-requests/${r.id}/worksheet`).set(a.admin.auth).set(a.org)).body.status).toBe("contract_draft");

    // leasing: the buyer must be in the system with a valid limit
    const l = await signedLetter(t, a.admin, a.org, "leasing", B(2));
    const buyer = await approvedOrg(t, 632, { compliance: co });
    const lw = { project: "فروش اقساطی حسگر", product: "حسگر دما", ghazal: "yes", buyerName: "شرکت خریدار", buyerId: "12345678901", buyerNeed: "پایش دمای کوره", serial: "SN-1", invoiceAmount: B(2),
      costs: { P3: { total: B(2), own: "0" } }, docs: Object.fromEntries(["preInvoice", "serialPhoto", "pricing", "costTables", "buyerSite"].map((k) => [k, doc])) };
    let lv = (await put(a.admin, a.org, l.id, lw).expect(200)).body;
    expect(lv.buyer.state).toBe("not_registered");
    expect((await t.http.post(`${V}/service-requests/${l.id}/buyer-invite`).set(a.admin.auth).set(a.org).set(idem()).send({ mobile: "09125556677" }).expect(200)).body.buyer.state).toBe("invited");
    expect((await t.db.query(`select 1 from sms_outbox where to_mobile = '09125556677' and template = 'buyer.invite'`)).rows.length).toBe(1);
    lv = (await put(a.admin, a.org, l.id, { ...lw, buyerId: buyer.nationalId }).expect(200)).body;
    expect(lv.buyer.state).toBe("no_case");
    expect((await signed(a.admin, a.org, `${V}/service-requests/${l.id}/submit`)).body.error.code).toBe("BUYER_LIMIT_REQUIRED");
    await limit(buyer.orgId, buyer.admin.userId);
    expect((await t.http.get(`${V}/service-requests/${l.id}/worksheet`).set(a.admin.auth).set(a.org)).body.buyer).toMatchObject({ state: "valid", org_id: buyer.orgId });
    expect((await signed(a.admin, a.org, `${V}/service-requests/${l.id}/submit`)).body.status).toBe("submitted");
    // the limit check runs on the buyer, who receives the facility
    await staffPost(an, l.id, "screening", { outcome: "pass" }).expect(200);
    await staffPost(an, l.id, "limit-check", { ra: 0.8, re: 0.7, reason: "خریدار مصرف‌کننده‌ی نهایی است" }).expect(200);
    const sd = (await t.http.get(`${V}/admin/service-requests/${l.id}`).set(an.auth).expect(200)).body;
    expect(sd.review.limitcheck.holder).toBe(buyer.orgId);
    expect(sd.seller_facility_ceiling).not.toBeNull();
  });
});
