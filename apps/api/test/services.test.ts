/**
 * The service flow (doc 09, approved 2026-12-07): catalogue → Ghazal inquiry (manual) → opened facilities → request letter
 * → credit limit → worksheet. The guarantee needs no inquiry; the tokenised application waits for the fund (crowdfunding).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, staff, approvedOrg, Session, stepUp, idem, grantCreditLimit, signedLetter } from "./helpers.js";
import { prepareCase, submitCase, acceptAll, BOARD_NC, finishChain } from "./case-flow.js";

let t: TestApp;
let co: Session, an: Session, cm: Session, fm: Session, tech: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09357780001", "compliance_officer");
  an = await staff(t, "09357780002", "analyst");
  cm = await staff(t, "09357780004", "credit_manager");
  fm = await staff(t, "09357780005", "fund_manager");
  tech = await staff(t, "09357780006", "technical_expert");
});
afterAll(async () => t.close());
const V = "/api/v1";
const B = (toman: number) => String(BigInt(toman) * 10n * 1_000_000_000n); // billion toman → rials
const tomorrow = () => new Date(Date.now() + 3.5 * 3600_000 + 86400_000).toISOString().slice(0, 10);

async function sign(a: { admin: Session; org: Record<string, string> }, id: string) {
  const s = await stepUp(t, a.admin, "POST", `${V}/service-requests/${id}/sign`, {});
  return t.http.post(`${V}/service-requests/${id}/sign`).set(a.admin.auth).set({ ...a.org, "x-step-up-token": s }).set(idem()).send({});
}
const svc = (cat: any, s: string) => cat.services.find((x: any) => x.service === s);
const inquiryBody = { request_text: "احتراماً خواهشمند است اطلاعات شرکت در سامانه‌ی غزال بررسی و خدمات قابل دریافت تعیین شود.", interests: ["contract", "growth"], ghazal_up_to_date: true, consent: true };
const ghazal = { kb: "دانش‌بنیان نوع ۲ — تولیدی", kb_valid_to: "1406/05/18", products: "حسگر دمای صنعتی", stage: "تولید و فروش", sales: "۱۴۰۴: ۵ میلیارد تومان" };

describe("the service flow (doc 09)", () => {
  it("facilities need the Ghazal inquiry; the guarantee does not; the expert opens routes with ceilings", async () => {
    const a = await approvedOrg(t, 401, { compliance: co });
    await t.http.put(`${V}/org/profile`).set(a.admin.auth).set(a.org).send({ kb_status: "yes", activity_field: "سخت‌افزار", province: "تهران", sales_last_year: B(5) }).expect(200);
    let cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(svc(cat, "contract").status).toBe("inquiry_needed");
    expect(svc(cat, "guarantee").status).toBe("open");
    expect(cat.sales_band).toBe(1);
    expect((await t.http.post(`${V}/service-requests`).set(a.admin.auth).set(a.org).set(idem()).send({ service: "contract" })).body.error.code).toBe("SERVICE_NOT_OPEN");

    const i = (await t.http.post(`${V}/service-inquiry`).set(a.admin.auth).set(a.org).set(idem()).send(inquiryBody).expect(201)).body;
    expect((await t.http.post(`${V}/service-inquiry`).set(a.admin.auth).set(a.org).set(idem()).send(inquiryBody)).body.error.code).toBe("INQUIRY_OPEN");
    cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body;
    expect(svc(cat, "contract").status).toBe("waiting");
    // the company cannot see staff endpoints; the expert decides only after recording Ghazal
    expect((await t.http.get(`${V}/admin/service-inquiries`).set(a.admin.auth)).status).toBe(403);
    const open = { contract: { on: true, max_rials: B(5) }, growth: { on: true, max_rials: B(3) }, prototype: { on: false, note: "محصول به تولید رسیده است" } };
    expect((await t.http.post(`${V}/admin/service-inquiries/${i.id}/decision`).set(an.auth).set(idem()).send({ decision: "open", opened: open, message: "خدمات باز شد." })).body.error.code).toBe("GHAZAL_REQUIRED");
    await t.http.post(`${V}/admin/service-inquiries/${i.id}/ghazal`).set(an.auth).set(idem()).send(ghazal).expect(200);
    // above the guideline cap (contract: 8 bn toman with approval) is refused
    expect((await t.http.post(`${V}/admin/service-inquiries/${i.id}/decision`).set(an.auth).set(idem()).send({ decision: "open", opened: { contract: { on: true, max_rials: B(9) } }, message: "خدمات باز شد." })).body.error.code).toBe("OPENED_INVALID");
    await t.http.post(`${V}/admin/service-inquiries/${i.id}/decision`).set(an.auth).set(idem()).send({ decision: "open", opened: open, message: "اطلاعات شرکت بررسی شد؛ دو خدمت باز است." }).expect(200);
    cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body;
    expect(svc(cat, "contract")).toMatchObject({ status: "open", max_rials: B(5) });
    expect(svc(cat, "prototype")).toMatchObject({ status: "closed", note: "محصول به تولید رسیده است" });
    expect(cat.inquiry.ghazal).toEqual({ kb: ghazal.kb, kb_valid_to: ghazal.kb_valid_to, products: ghazal.products, stage: ghazal.stage }); // no staff-only fields
    const notes = (await t.http.get(`${V}/notifications`).set(a.admin.auth).set(a.org)).body;
    expect(JSON.stringify(notes)).toContain("خدمات قابل دریافت شما مشخص شد");

    // a reassessment within 12 months needs a change in Ghazal; meanwhile the opened routes stay open
    expect((await t.http.post(`${V}/service-inquiry`).set(a.admin.auth).set(a.org).set(idem()).send(inquiryBody)).body.error.code).toBe("REASSESS_TOO_SOON");
    const again = (await t.http.post(`${V}/service-inquiry`).set(a.admin.auth).set(a.org).set(idem()).send({ ...inquiryBody, change_note: "محصول تازه‌ی حسگر رطوبت در غزال ثبت شد" }).expect(201)).body;
    expect(again.kind).toBe("again");
    expect(svc((await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body, "contract").status).toBe("open");
    await t.http.post(`${V}/admin/service-inquiries/${again.id}/ghazal`).set(an.auth).set(idem()).send(ghazal).expect(200);
    await t.http.post(`${V}/admin/service-inquiries/${again.id}/decision`).set(an.auth).set(idem()).send({ decision: "decline", message: "تغییری که خدمت تازه‌ای باز کند دیده نشد." }).expect(200);
    expect(svc((await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body, "contract").status).toBe("open"); // a declined reassessment keeps the previous result
  });

  it("applies the sales rules; the credit expert edits them (versioned)", async () => {
    const a = await approvedOrg(t, 402, { compliance: co });
    await t.http.put(`${V}/org/profile`).set(a.admin.auth).set(a.org).send({ sales_last_year: B(30) }).expect(200);
    let cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body;
    expect(svc(cat, "prototype").status).toBe("not_eligible");
    expect(svc(cat, "guarantee").status).toBe("open");
    await t.http.put(`${V}/org/profile`).set(a.admin.auth).set(a.org).send({ sales_last_year: B(90) }).expect(200);
    cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body;
    expect(svc(cat, "guarantee").status).toBe("not_eligible");
    expect((await t.http.post(`${V}/service-inquiry`).set(a.admin.auth).set(a.org).set(idem()).send(inquiryBody)).body.error.code).toBe("SALES_ABOVE_BAND");

    const rules = (await t.http.get(`${V}/admin/service-rules`).set(cm.auth).expect(200)).body;
    expect((await t.http.put(`${V}/admin/service-rules`).set(fm.auth).send({ ...rules, version: undefined })).status).toBe(403);
    const r2 = (await t.http.put(`${V}/admin/service-rules`).set(cm.auth).send({ band1: rules.band1, band2: B(100), midExcluded: [], caps: rules.caps, note: "بازنگری دستورالعمل" }).expect(200)).body;
    expect(r2.version).toBe(rules.version + 1);
    cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body;
    expect(svc(cat, "guarantee").status).toBe("open");
    expect((await t.http.put(`${V}/admin/service-rules`).set(cm.auth).send({ band1: B(100), band2: B(7), midExcluded: [], caps: {} })).body.error.code).toBe("RULES_INVALID");
    await t.http.put(`${V}/admin/service-rules`).set(cm.auth).send({ band1: rules.band1, band2: rules.band2, midExcluded: rules.midExcluded, caps: rules.caps, note: "بازگشت" }).expect(200);
  });

  it("the fund manager sets the rates per service with OTP (versioned); the company sees them; rules keep a history", async () => {
    const a = await approvedOrg(t, 431, { compliance: co });
    const cur = (await t.http.get(`${V}/admin/service-rates`).set(an.auth).expect(200)).body;
    expect(cur.current.bps.growth).toBe(2000);
    const bps = { ...cur.current.bps, growth: 1800, guarantee: 250 };
    const path = `${V}/admin/service-rates`;
    expect((await t.http.put(path).set(cm.auth).send({ bps })).status).toBe(403);
    expect((await t.http.put(path).set(fm.auth).send({ bps })).status).toBe(403); // OTP needed
    const bad = { ...bps, growth: 20000 };
    const su0 = await stepUp(t, fm, "PUT", path, { bps: bad });
    expect((await t.http.put(path).set(fm.auth).set("x-step-up-token", su0).send({ bps: bad })).body.error.code).toBe("RATES_INVALID");
    const su = await stepUp(t, fm, "PUT", path, { bps, note: "مصوبه‌ی هیئت‌مدیره" });
    const v = (await t.http.put(path).set(fm.auth).set("x-step-up-token", su).send({ bps, note: "مصوبه‌ی هیئت‌مدیره" }).expect(200)).body;
    expect(v.version).toBe(cur.current.version + 1);
    const cat = (await t.http.get(`${V}/services`).set(a.admin.auth).set(a.org)).body;
    expect(cat.rates.bps).toMatchObject({ growth: 1800, guarantee: 250 });
    const h = (await t.http.get(`${V}/admin/service-rates`).set(fm.auth)).body;
    expect(h.history[0]).toMatchObject({ version: v.version, note: "مصوبه‌ی هیئت‌مدیره" });
    expect((await t.http.get(`${V}/admin/service-rules/history`).set(cm.auth).expect(200)).body.history.length).toBeGreaterThan(0);
  });

  it("a letter opens the case; with a valid limit it goes straight to the worksheet or to limit_short", async () => {
    // no case without a reason; a signed guarantee letter opens it
    const a = await approvedOrg(t, 403, { compliance: co });
    await t.http.put(`${V}/org/purposes`).set(a.admin.auth).set(a.org).send({ invest: false, financing: true }).expect(200);
    expect((await t.http.get(`${V}/case`).set(a.admin.auth).set(a.org)).body.error.code).toBe("NO_CASE");
    const r = (await t.http.post(`${V}/service-requests`).set(a.admin.auth).set(a.org).set(idem()).send({ service: "guarantee" }).expect(201)).body;
    expect((await sign(a, r.id)).body.error.code).toBe("LETTER_INCOMPLETE");
    await t.http.patch(`${V}/service-requests/${r.id}`).set(a.admin.auth).set(a.org).send({ subject: "ضمانت پیش‌پرداخت", amount_rials: B(1), collateral_offered: ["cheque"] }).expect(200);
    const s = (await sign(a, r.id).then((x) => x.body));
    expect(s).toMatchObject({ status: "limit" });
    expect(s.request_no).toMatch(/^SR-14\d{2}-\d{5}$/); // Jalali year, like CR- case numbers
    expect((await t.http.get(`${V}/case`).set(a.admin.auth).set(a.org).expect(200)).body.state).toBe("opened");
    expect((await t.http.patch(`${V}/service-requests/${r.id}`).set(a.admin.auth).set(a.org).send({ subject: "تغییر" })).body.error.code).toBe("WRONG_STATE");
    expect((await t.http.post(`${V}/service-requests`).set(a.admin.auth).set(a.org).set(idem()).send({ service: "guarantee" })).body.error.code).toBe("REQUEST_ACTIVE");

    // a company with a valid limit: checked at once (guarantee capacity = what is left, scaled to the class)
    const b = await approvedOrg(t, 404, { compliance: co });
    const ceilings = { guarantee: { cheque: B(20), mortgage_2: B(30), mortgage_1: B(50) }, facility: { cheque: B(5), mortgage_2: B(7), mortgage_1: B(12) } };
    await grantCreditLimit(t, b.orgId, fm.userId, BigInt(B(20)), BigInt(B(20)) * 10n / 5n, 0.8, 0.7, ceilings);
    const fits = await signedLetter(t, b.admin, b.org, "guarantee", B(2), ["cheque"]);
    expect(fits.status).toBe("worksheet");
    // one live request per service until the contract stage (doc 09 S21): a second guarantee waits
    expect((await t.http.post(`${V}/service-requests`).set(b.admin.auth).set(b.org).set(idem()).send({ service: "guarantee" })).body.error.code).toBe("REQUEST_ACTIVE");
    const c = await approvedOrg(t, 413, { compliance: co });
    await grantCreditLimit(t, c.orgId, fm.userId, BigInt(B(20)), BigInt(B(20)) * 10n / 5n, 0.8, 0.7, ceilings);
    const short = await signedLetter(t, c.admin, c.org, "guarantee", B(60), ["cheque"]);
    expect(short.status).toBe("limit_short");
    const cut = (await t.http.post(`${V}/service-requests/${short.id}/resolve`).set(c.admin.auth).set(c.org).set(idem()).send({ action: "reduce" }).expect(200)).body;
    expect(cut).toMatchObject({ status: "worksheet", amount_rials: short.limit_capacity });
  });

  it("a short limit offers reduce, add property or cancel; a waiting letter is checked when the limit is released", async () => {
    const b = await approvedOrg(t, 405, { compliance: co });
    const ceilings = { guarantee: { cheque: B(20), mortgage_2: B(30), mortgage_1: B(50) }, facility: { cheque: B(5), mortgage_2: B(7), mortgage_1: B(12) } };
    await grantCreditLimit(t, b.orgId, fm.userId, BigInt(B(20)), BigInt(B(20)) * 10n / 5n, 0.8, 0.7, ceilings);
    const lim = (await t.http.get(`${V}/case/limit`).set(b.admin.auth).set(b.org)).body.limit;
    const s1 = await signedLetter(t, b.admin, b.org, "guarantee", B(30), ["cheque"]);
    expect(s1.status).toBe("limit_short");
    expect(BigInt(s1.limit_capacity)).toBe(BigInt(lim.available));
    // property offered: capacity scales to the first-degree mortgage ceiling
    const p = (await t.http.post(`${V}/service-requests/${s1.id}/resolve`).set(b.admin.auth).set(b.org).set(idem()).send({ action: "add_property" }).expect(200)).body;
    expect(p.status).toBe("worksheet");
    expect(p.collateral_offered).toContain("property");

    // the waiting case: a letter signed before any limit, then the whole chain to release
    const a = await approvedOrg(t, 406, { compliance: co, financing: true, extraPeople: [{ nationalCode: BOARD_NC, name: "رضا کریمی", roles: ["board"] }] });
    const reqs = (await t.http.get(`${V}/service-requests`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(reqs[0]).toMatchObject({ service: "guarantee", status: "limit" });
    const { caseId } = await prepareCase(t, a);
    await submitCase(t, a);
    await acceptAll(t, an, caseId);
    await t.http.post(`${V}/admin/cases/${caseId}/financials/lock`).set(an.auth).expect(200);
    await t.http.post(`${V}/admin/cases/${caseId}/visit`).set(an.auth).send({ visit_date: tomorrow(), visit_time: "10:00", visitor_id: tech.userId }).expect(201);
    await t.http.post(`${V}/case/visit/confirm`).set(a.admin.auth).set(a.org).expect(200);
    await t.http.post(`${V}/admin/cases/${caseId}/visit/report`).set(tech.auth).send({ findings: "خط تولید فعال." }).expect(200);
    const fc = (await t.http.get(`${V}/admin/cases/${caseId}`).set(an.auth).expect(200)).body;
    for (const i of fc.items.filter((x: any) => x.original_required && x.state === "accepted")) await t.http.post(`${V}/admin/cases/${caseId}/items/${i.id}/original-received`).set(tech.auth).expect(200);
    await t.http.post(`${V}/admin/cases/${caseId}/scoring`).set(an.auth).send({ activity_type: "production_line", guarantee: { rc: 0.9, ra: 0.8, re: 0.7 }, reasons: { rc: "سابقه‌ی پرداخت منظم", ra: "خط تولید فعال", re: "بازار پایدار" } }).expect(200);
    await t.http.post(`${V}/admin/cases/${caseId}/scoring/submit`).set(an.auth).send({ summary: "محاسبه انجام شد و برای تأیید ارسال می‌شود." }).expect(200);
    await finishChain(t, caseId, co, fm);
    const after = (await t.http.get(`${V}/service-requests/${reqs[0].id}`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(after.status).toBe("worksheet");
    expect(after.events.map((e: any) => e.to_status)).toEqual(["letter", "limit", "worksheet"]);
  });

  it("keeps each company's requests to itself; the tokenised application waits for the fund", async () => {
    const a = await approvedOrg(t, 407, { compliance: co });
    const b = await approvedOrg(t, 408, { compliance: co });
    const r = (await t.http.post(`${V}/service-requests`).set(a.admin.auth).set(a.org).set(idem()).send({ service: "guarantee" }).expect(201)).body;
    expect((await t.http.get(`${V}/service-requests/${r.id}`).set(b.admin.auth).set(b.org)).status).toBe(404);
    expect((await t.http.patch(`${V}/service-requests/${r.id}`).set(b.admin.auth).set(b.org).send({ subject: "x".repeat(5) })).status).toBe(404);
    expect((await t.http.get(`${V}/service-requests`).set(b.admin.auth).set(b.org)).body).toEqual([]);
    // crowdfunding opens only through an investment request (S14); the fund manager's switch only closes it
    expect((await t.http.post(`${V}/admin/orgs/${a.orgId}/crowdfunding`).set(an.auth).set(idem()).send({ enabled: false, note: "بستن" })).status).toBe(403);
    expect((await t.http.post(`${V}/admin/orgs/${a.orgId}/crowdfunding`).set(fm.auth).set(idem()).send({ enabled: true, note: "انتخاب مستقیم" })).body.error.code).toBe("USE_INVESTMENT_REQUEST");
    await t.http.post(`${V}/admin/orgs/${a.orgId}/crowdfunding`).set(fm.auth).set(idem()).send({ enabled: false, note: "بستن تأمین مالی جمعی" }).expect(200);
    expect((await t.http.get(`${V}/org/profile`).set(a.admin.auth).set(a.org)).body.crowdfunding_enabled).toBe(false);
  });

  it("investment requests: more documents, then crowdfunding by the fund manager opens the application and the case (D7)", async () => {
    const tok = await staff(t, "09357780007", "tokenisation_officer");
    const a = await approvedOrg(t, 409, { compliance: co });
    const b = await approvedOrg(t, 410, { compliance: co });
    const body = { title: "حسگر رطوبت خاک", summary: "توسعه‌ی تولید حسگر رطوبت خاک برای کشاورزی دقیق؛ نمونه آماده و فروش آزمایشی انجام شده است.", stage: "pilot", amount_rials: B(30) };
    const r = (await t.http.post(`${V}/investment-requests`).set(a.admin.auth).set(a.org).set(idem()).send(body).expect(201)).body;
    expect(r.request_no).toMatch(/^IN-\d{4}-\d{5}$/);
    expect(r.status).toBe("submitted");
    expect((await t.http.post(`${V}/investment-requests`).set(a.admin.auth).set(a.org).set(idem()).send(body)).body.error.code).toBe("INVESTMENT_OPEN");
    // isolation
    expect((await t.http.get(`${V}/investment-requests`).set(b.admin.auth).set(b.org)).body).toEqual([]);
    expect((await t.http.post(`${V}/investment-requests/${r.id}/withdraw`).set(b.admin.auth).set(b.org).set(idem()).send({})).status).toBe(404);
    // the officer asks for more; the company answers
    await t.http.post(`${V}/admin/investment-requests/${r.id}/decision`).set(tok.auth).set(idem()).send({ decision: "more_docs", note: "جدول بازار هدف را بفرستید." }).expect(200);
    expect((await t.http.post(`${V}/investment-requests/${r.id}/resubmit`).set(a.admin.auth).set(a.org).set(idem()).send({ note: "جدول بازار هدف پیوست شد." }).expect(200)).body.status).toBe("submitted");
    // the officer may recommend it; that gives the fund manager a task and decides nothing
    const rec = (who: any, note = "بازار آماده و فروش جاری دارد") => t.http.post(`${V}/admin/investment-requests/${r.id}/recommend`).set(who.auth).set(idem()).send({ note });
    expect((await rec(an)).status).toBe(403);
    expect((await rec(tok).expect(200)).body).toMatchObject({ status: "submitted", recommend_note: "بازار آماده و فروش جاری دارد" });
    expect((await t.db.query(`select assignee_role from tasks where linked_type = 'investment_request' and linked_id = $1 and status = 'open'`, [r.id])).rows.map((x: any) => x.assignee_role)).toContain("fund_manager");
    expect((await t.http.get(`${V}/investment-requests`).set(a.admin.auth).set(a.org)).body[0]).not.toHaveProperty("recommend_note");
    // crowdfunding is the fund manager's
    expect((await t.http.post(`${V}/admin/investment-requests/${r.id}/decision`).set(tok.auth).set(idem()).send({ decision: "crowdfunding", note: "انتخاب برای تأمین مالی جمعی" })).body.error.code).toBe("FUND_MANAGER_ONLY");
    expect((await t.http.get(`${V}/case`).set(a.admin.auth).set(a.org)).status).toBe(404);
    const d = (await t.http.post(`${V}/admin/investment-requests/${r.id}/decision`).set(fm.auth).set(idem()).send({ decision: "crowdfunding", note: "انتخاب برای تأمین مالی جمعی" }).expect(200)).body;
    expect(d.status).toBe("crowdfunding");
    expect((await t.http.get(`${V}/org/profile`).set(a.admin.auth).set(a.org)).body.crowdfunding_enabled).toBe(true);
    expect((await t.http.get(`${V}/case`).set(a.admin.auth).set(a.org).expect(200)).body.state).toBe("opened");
    const one = (await t.http.get(`${V}/admin/investment-requests/${r.id}`).set(fm.auth).expect(200)).body;
    expect(one.events.map((e: any) => e.to_status)).toEqual(["submitted", "more_docs", "submitted", "crowdfunding"]);
    expect((await t.http.post(`${V}/admin/investment-requests/${r.id}/decision`).set(fm.auth).set(idem()).send({ decision: "rejected", note: "پس از انتخاب" })).status).toBe(409);
  });

  it("investment requests: credit scoring opens the credit case without a letter", async () => {
    const tok = await staff(t, "09357780008", "tokenisation_officer");
    const a = await approvedOrg(t, 411, { compliance: co });
    const r = (await t.http.post(`${V}/investment-requests`).set(a.admin.auth).set(a.org).set(idem()).send({ title: "سامانه‌ی پایش", summary: "سامانه‌ی پایش مصرف انرژی ساختمان‌های اداری با فروش به سه سازمان دولتی در سال گذشته.", stage: "sales", amount_rials: B(12) }).expect(201)).body;
    await t.http.post(`${V}/admin/investment-requests/${r.id}/decision`).set(tok.auth).set(idem()).send({ decision: "scoring", note: "برای ادامه، اعتبارسنجی لازم است." }).expect(200);
    expect((await t.http.get(`${V}/case`).set(a.admin.auth).set(a.org).expect(200)).body.state).toBe("opened");
    expect((await t.http.get(`${V}/org/profile`).set(a.admin.auth).set(a.org)).body.crowdfunding_enabled).toBe(false);
  });
});
