import { readFileSync } from "node:fs";
/**
 * Doc 10: the tail after the committee — contract builder, approval, digital signature, time slots, signing in person,
 * the multiple-use contract and its activation, payment through Cobank; debt purchase; guarantees with deposit and fee,
 * and a later guarantee under a multiple-use contract.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { makeApp, TestApp, idem, staff, approvedOrg, addMember, stepUp, Session, uploadDoc, grantCreditLimit, signedLetter, verifiedAccount, contractInput } from "./helpers.js";
import { docxText } from "../src/contracts/templates.js";

let t: TestApp;
let co: Session, an: Session, an2: Session, fm: Session, cm: Session, fin: Session, fmg: Session, both: Session, sa: Session;
let fund: any;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09358880001", "compliance_officer");
  an = await staff(t, "09358880002", "analyst");
  an2 = await staff(t, "09358880003", "analyst");
  fm = await staff(t, "09358880004", "fund_manager");
  cm = await staff(t, "09358880005", "credit_manager");
  fin = await staff(t, "09358880006", "finance_officer");
  fmg = await staff(t, "09358880007", "finance_manager");
  both = await staff(t, "09358880008", "finance_officer", "finance_manager");
  sa = await staff(t, "09358880009", "super_admin");
  // the fund organisation and money in its wallet (payouts come from it, doc 10 C10)
  fund = await approvedOrg(t, 990, { compliance: co, name: "صندوق پژوهش و فناوری نمونه" });
  await t.db.query(`update orgs set org_kind = 'fund' where id = $1`, [fund.orgId]);
  const acct = await verifiedAccount(t, fund.admin, fund.orgId, fund.nationalId, "0170000000000000000990");
  await deposit(fund, acct.iban, 100n * B1);
});
afterAll(async () => t.close());

const V = "/api/v1";
const B1 = 10_000_000_000n; // 1 bn toman in rials
const B = (toman: number) => String(BigInt(toman) * B1);
const CEIL = { guarantee: { cheque: B(30), mortgage_2: B(45), mortgage_1: B(75) }, facility: { cheque: B(8), mortgage_2: B(12), mortgage_1: B(20) } };
const tehran = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const plus = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
/** The next working days (not Thursday, Friday or one of the fund's holidays). */
const workdays = async (n: number) => {
  const off = new Set((await t.db.query(`select to_char(date, 'YYYY-MM-DD') as d from holidays`)).rows.map((r: any) => r.d));
  const out: string[] = [];
  for (let d = 1; out.length < n; d++) { const x = plus(tehran(), d); if (![4, 5].includes(new Date(`${x}T00:00:00Z`).getUTCDay()) && !off.has(x)) out.push(x); }
  return out;
};
const friday = () => { for (let d = 1; ; d++) { const x = plus(tehran(), d); if (new Date(`${x}T00:00:00Z`).getUTCDay() === 5) return x; } };

async function deposit(a: any, iban: string, amount: bigint) {
  const ins = await t.http.get(`${V}/deposit-instructions`).set(a.admin.auth).set(a.org).expect(200);
  t.cobank.deposit({ payId: ins.body.payment_id, amount, sourceIban: iban });
  await t.http.post(`${V}/admin/deposits/poll`).set(fin.auth).expect(200);
}
async function otp(s: Session, org: any, method: "POST" | "PUT", path: string, body: object = {}) {
  const su = await stepUp(t, s, method, path, body);
  const r = method === "POST" ? t.http.post(path) : t.http.put(path);
  return r.set(s.auth).set({ ...(org ?? {}), "x-step-up-token": su }).set(idem()).send(body);
}
const sp = (s: Session, id: string, what: string, body: object = {}) => t.http.post(`${V}/admin/service-requests/${id}/${what}`).set(s.auth).set(idem()).send(body);
const balances = async (x: any) => (await t.http.get(`${V}/balances`).set(x.admin.auth).set(x.org).expect(200)).body;
const contracts = async (id: string) => (await t.http.get(`${V}/admin/service-requests/${id}/contracts`).set(an.auth).expect(200)).body;
const status = async (id: string) => (await t.db.query(`select status from service_requests where id = $1`, [id])).rows[0].status;

/** A company with a limit, a preparer and a verified account. */
async function company(n: number) {
  const a = await approvedOrg(t, n, { compliance: co });
  await grantCreditLimit(t, a.orgId, cm.userId, undefined, undefined, undefined, undefined, CEIL);
  const prep = await addMember(t, a.admin, a.orgId, `0912444${String(n).padStart(4, "0")}`, "preparer");
  const acct = await verifiedAccount(t, a.admin, a.orgId, a.nationalId, `01700000000000000000${String(n).slice(-2)}`);
  return { ...a, prep, acct };
}

/** Through the review to the committee (the worksheet's own tests cover each stage). */
async function toCommittee(a: any, service: string, amount: string, w: (doc: string) => object, letterId?: string) {
  const r = letterId ? { id: letterId, status: await status(letterId) } : await signedLetter(t, a.admin, a.org, service, amount);
  expect(r.status).toBe("worksheet");
  const doc = await uploadDoc(t, a.prep, a.orgId);
  const saved = (await t.http.put(`${V}/service-requests/${r.id}/worksheet`).set(a.prep.auth).set(a.org).send({ worksheet: w(doc) }).expect(200)).body;
  expect(saved.missing).toEqual([]);
  expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${r.id}/submit`)).body.status).toBe("submitted");
  await sp(an, r.id, "screening", { outcome: "pass" }).expect(200);
  await sp(an, r.id, "limit-check", { ra: 0.9, re: 0.9, reason: "طرح با فعالیت جاری شرکت سازگار است" }).expect(200);
  const v = (await sp(an, r.id, "visit", { visit_date: tehran(), findings: "محل طرح بازدید شد و مطابق اظهارات بود." }).expect(200)).body;
  if (v.status === "predefense") await sp(an, r.id, "predefense", { outcome: "pass", meeting_on: tehran() }).expect(200);
  expect(await status(r.id)).toBe("committee");
  return r.id as string;
}

/** The expert fills every editable blank, saves versions, sends; another person approves; the company signs; slots; in person. */
async function throughSigning(a: any, id: string, received: object[] = [{ kind: "cheque", amount: B(1) }, { kind: "promissory", amount: B(1) }]) {
  for (const c of (await contracts(id)).contracts) {
    const fill = Object.fromEntries(c.fields.filter((f: any) => f.missing && f.editable).map((f: any) => [f.label, `نمونه ${f.label}`]));
    if (Object.keys(fill).length) await t.http.put(`${V}/admin/contracts/${c.id}`).set(an.auth).send({ values: fill }).expect(200);
    await t.http.post(`${V}/admin/contracts/${c.id}/versions`).set(an.auth).set(idem()).send({}).expect(201);
  }
  expect((await sp(an, id, "contracts/submit").expect(200)).body.status).toBe("contract_review");
  expect((await sp(cm, id, "contracts/decision", { decision: "approve" }).expect(200)).body.status).toBe("signing");
  expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/contracts/sign`)).body.status).toBe("slots");
  const days = await workdays(3);
  await sp(an, id, "slots", { slots: days.map((d) => ({ date: d, from: "10:00", to: "11:00" })), place: "دفتر صندوق" }).expect(200);
  await t.http.post(`${V}/service-requests/${id}/slot`).set(a.admin.auth).set(a.org).set(idem()).send({ index: 0 }).expect(200);
  return (await sp(an, id, "in-person", { received }).expect(200)).body;
}

async function settle(payoutId: string) {
  t.cobank.setSettlement(payoutId, "TRANSFERRED");
  return (await t.http.post(`${V}/admin/jobs/service-payouts/run`).set(sa.auth).expect(200)).body;
}

const internalWs = (doc: string) => ({
  project: "خط بسته‌بندی هوشمند", product: "دستگاه بسته‌بندی", site: "تهران، شهرک صنعتی", goal: "افزایش ظرفیت خط", opPlan: "خرید و نصب در ۶ ماه",
  costs: { P1: { total: B(3), own: B(1) } }, docs: { costTables: doc, prodPlan: doc, sitePhoto: doc },
});
const guaranteeWs = (doc: string, over: object = {}) => ({
  contactName: "مریم رابط", contactMobile: "09121112233", companyPhone: "02188776655", repName: "علی نماینده", repNc: "0012345678",
  gType: "performance", gAmount: B(1), gMonths: "12", project: "حسن انجام تعهدات قرارداد پالایشگاه", contractNo: "PR-1405-77", contractAmount: B(10), changePct: "25",
  beneficiary: "شرکت پالایش نفت", benNid: "10101234567", benKind: "gov", benPhone: "02166554433", feeMode: "fee", docs: { gContract: doc }, ...over,
});

describe("contracts, signing, multiple-use contract and payout (doc 10 C4–C10)", () => {
  it("internal jo'ale with a services multiple-use contract: draft → approval → signature → slots → in person → activation → payout", async () => {
    const a = await company(901);
    const other = await company(902);
    const id = await toCommittee(a, "internal", B(2), internalWs);
    const until = plus(tehran(), 365);
    // the committee: template, locked numbers, collateral; the multiple-use contract may not exceed the limit
    const contract = { template: "ij", values: { "مبلغ جعل (عدد)": B(2), "تعداد": "4", "مبلغ تأمین هزینه‌ها (عدد)": B(2), "مبلغ پرداخت مرحله اول": B(1), "تعداد چک ضمانت 1": "1", "مبلغ چک ضمانت 1": B(3), "تعداد چک ضمانت 2": "1", "مبلغ چک ضمانت 2": B(3), "مبلغ سفته": B(3), "دوره تنفس (ماه)": "6", "فاصله اقساط (ماه)": "2", "نرخ وجه التزام روزانه": "0.1" }, collateral: [{ kind: "cheque", amount: B(2) }, { kind: "promissory", amount: B(2) }] };
    expect((await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { ...contract, template: "cj" } })).body.error.code).toBe("TEMPLATE_NOT_ALLOWED");
    expect((await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract, framework: { kind: "services", ceiling: B(5000), valid_to: until } })).body.error.code).toBe("CEILING_ABOVE_LIMIT");
    expect((await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract, framework: { kind: "services", ceiling: B(5), valid_to: until } }).expect(200)).body.status).toBe("contract_draft");

    // the builder: values by source; committee numbers are locked; another company's staff view is not the company's
    let list = await contracts(id);
    expect(list.contracts.map((c: any) => [c.template, c.role, c.status])).toEqual([["ij", "main", "draft"], ["fs", "framework", "draft"]]);
    const ij = list.contracts[0];
    const f = Object.fromEntries(ij.fields.map((x: any) => [x.label, x]));
    expect(f["نام شرکت"]).toMatchObject({ source: "company", value: "شرکت نمونه 901", editable: true });
    expect(f["مبلغ جعل (عدد)"]).toMatchObject({ source: "committee", editable: false });
    expect(f["مبلغ جعل (حروف)"].value).toContain("میلیارد");
    expect(f["تعداد صفحات"]).toMatchObject({ source: "manual", value: "", missing: true, editable: true });
    expect(f["شماره قرارداد"].value).toMatch(/CT-\d{4}-\d{5}/);
    expect((await t.http.put(`${V}/admin/contracts/${ij.id}`).set(an.auth).send({ values: { "مبلغ جعل (عدد)": "1" } })).body.error.code).toBe("FIELD_LOCKED");
    expect((await t.http.get(`${V}/admin/service-requests/${id}/contracts`).set(a.admin.auth)).status).toBe(403);
    // nothing to send without versions; a version is a Word file the company cannot see yet
    expect((await sp(an, id, "contracts/submit")).body.error.code).toBe("NO_VERSION");
    const v1 = (await t.http.post(`${V}/admin/contracts/${ij.id}/versions`).set(an.auth).set(idem()).send({}).expect(201)).body;
    expect(v1.version).toBe(1);
    expect((await t.http.get(`${V}/documents/${v1.document_id}`).set(a.admin.auth).set(a.org)).status).toBe(404);
    expect(t.storage.bytes.get(`orgs/${a.orgId}/${v1.document_id}`)!.mime).toContain("wordprocessingml");
    await t.http.post(`${V}/admin/contracts/${list.contracts[1].id}/versions`).set(an.auth).set(idem()).send({}).expect(201);
    expect((await sp(an, id, "contracts/submit")).body.error.code).toBe("CONTRACT_INCOMPLETE"); // the guarantors are blank
    for (const c of list.contracts) {
      const fill = Object.fromEntries(c.fields.filter((x: any) => x.missing && x.editable).map((x: any) => [x.label, `نمونه ${x.label}`]));
      await t.http.put(`${V}/admin/contracts/${c.id}`).set(an.auth).send({ values: fill }).expect(200);
    }
    list = await contracts(id);
    expect(list.contracts.flatMap((c: any) => c.fields.filter((x: any) => x.missing).map((x: any) => `${c.template}:${x.label}`))).toEqual([]);
    expect((await sp(an, id, "contracts/submit")).body.error.code).toBe("VERSION_OUTDATED");
    for (const c of list.contracts) await t.http.post(`${V}/admin/contracts/${c.id}/versions`).set(an.auth).set(idem()).send({}).expect(201);
    expect((await sp(an, id, "contracts/submit").expect(200)).body.status).toBe("contract_review");

    // approval: only the credit manager, never the preparer; a return needs a note and goes back to the expert
    expect((await sp(an, id, "contracts/decision", { decision: "approve" })).status).toBe(403);
    expect((await sp(cm, id, "contracts/decision", { decision: "return" })).body.error.code).toBe("NOTE_REQUIRED");
    expect((await sp(cm, id, "contracts/decision", { decision: "return", note: "نشانی ضامن را کامل کنید." }).expect(200)).body.status).toBe("contract_draft");
    expect((await contracts(id)).contracts[0].return_note).toBe("نشانی ضامن را کامل کنید.");
    await t.http.put(`${V}/admin/contracts/${ij.id}`).set(an.auth).send({ values: { "نشانی ضامن 1": "تهران، خیابان نمونه، پلاک ۲" } }).expect(200);
    await t.http.post(`${V}/admin/contracts/${ij.id}/versions`).set(an.auth).set(idem()).send({}).expect(201);
    await sp(an, id, "contracts/submit").expect(200);
    await t.db.query(`insert into staff_roles (user_id, role) values ($1, 'credit_manager')`, [an.userId]);
    expect((await sp(an, id, "contracts/decision", { decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
    await t.db.query(`delete from staff_roles where user_id = $1 and role = 'credit_manager'`, [an.userId]);
    expect((await sp(cm, id, "contracts/decision", { decision: "approve" }).expect(200)).body.status).toBe("signing");

    // the company: published contracts, their print view and the final Word file; the notice asks it to sign
    const mine = (await t.http.get(`${V}/contracts?request_id=${id}`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(mine.map((c: any) => c.status)).toEqual(["published", "published"]);
    expect(mine[0].prepared_by).toBeUndefined();
    expect((await t.http.get(`${V}/contracts?request_id=${id}`).set(other.admin.auth).set(other.org).expect(200)).body).toEqual([]);
    expect((await t.http.get(`${V}/contracts/${mine[0].id}/preview`).set(other.admin.auth).set(other.org)).status).toBe(404);
    const pv = (await t.http.get(`${V}/contracts/${mine[0].id}/preview`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(pv.blocks.flatMap((b: any) => b.p ?? b.table.flat(2)).some((s: any) => s.field === "نام شرکت" && s.text === "شرکت نمونه 901")).toBe(true);
    const finalDoc = (await t.db.query(`select document_id from contracts where id = $1`, [mine[0].id])).rows[0].document_id;
    expect((await t.http.get(`${V}/documents/${finalDoc}/download`).set(a.admin.auth).set(a.org).expect(200)).body.url).toBeTruthy();
    const word = t.storage.bytes.get(`orgs/${a.orgId}/${finalDoc}`)!.data;
    expect(docxText(new Uint8Array(word))).toContain("شرکت نمونه 901");
    expect(strFromU8(unzipSync(new Uint8Array(word))["word/document.xml"])).not.toContain("<w:highlight");
    const note = async () => (await t.db.query(`select done_at from notifications where org_id = $1 and action_key = $2`, [a.orgId, `contract.sign:${id}`])).rows;
    expect((await note()).every((n: any) => n.done_at === null)).toBe(true);
    // the preparer may not sign; the signatory signs every contract with OTP; the notice is ticked
    expect((await t.http.post(`${V}/service-requests/${id}/contracts/sign`).set(a.prep.auth).set(a.org).set(idem()).send({})).status).toBe(403);
    expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/contracts/sign`)).body.status).toBe("slots");
    expect((await note()).length).toBeGreaterThan(0);
    expect((await note()).every((n: any) => n.done_at !== null)).toBe(true);

    // time slots: 2–4 on working days; the company picks one (or asks for others)
    const days = await workdays(3);
    expect((await sp(an, id, "slots", { slots: [{ date: friday(), from: "10:00", to: "11:00" }, { date: days[0], from: "10:00", to: "11:00" }] })).body.error.code).toBe("SLOTS_INVALID");
    await sp(an, id, "slots", { slots: days.slice(0, 2).map((d) => ({ date: d, from: "09:00", to: "10:00" })), place: "دفتر صندوق" }).expect(200);
    expect((await t.http.post(`${V}/service-requests/${id}/slot`).set(a.admin.auth).set(a.org).set(idem()).send({ none: true, note: "هیچ‌کدام مناسب نیست" }).expect(200)).body.status).toBe("slots");
    await sp(an, id, "slots", { slots: days.slice(1, 3).map((d) => ({ date: d, from: "11:00", to: "12:00" })) }).expect(200);
    expect((await t.http.post(`${V}/service-requests/${id}/slot`).set(a.admin.auth).set(a.org).set(idem()).send({ index: 7 })).status).toBe(400);
    expect((await t.http.post(`${V}/service-requests/${id}/slot`).set(a.admin.auth).set(a.org).set(idem()).send({ index: 2 })).body.error.code).toBe("SLOT_INVALID");
    expect((await t.http.post(`${V}/service-requests/${id}/slot`).set(a.admin.auth).set(a.org).set(idem()).send({ index: 1 }).expect(200)).body.status).toBe("in_person");

    // in person: contracts final, collateral in the register; the multiple-use contract waits for the fund manager
    expect((await sp(an, id, "in-person", { received: [{ kind: "cheque", amount: B(2), note: "چک صیادی با ظهرنویسی ضامن" }, { kind: "promissory", amount: B(2) }] }).expect(200)).body.status).toBe("activation");
    const reg = (await t.http.get(`${V}/admin/registers?kind=collateral`).set(cm.auth).expect(200)).body.filter((x: any) => x.org_id === a.orgId);
    expect(reg.map((x: any) => x.kind).sort()).toEqual(["cheque", "promissory"]);
    const fw = (await contracts(id)).contracts[1].framework;
    expect(fw).toMatchObject({ kind: "services", status: "signed", ceiling: B(5) });
    expect((await otp(cm, null, "POST", `${V}/admin/frameworks/${fw.id}/activate`)).status).toBe(403);
    expect((await otp(fm, null, "POST", `${V}/admin/frameworks/${fw.id}/activate`)).body.status).toBe("active");
    expect(await status(id)).toBe("payout");

    // the services contract has its first draw; the text the company signed does not change with the calendar
    expect((await t.http.get(`${V}/admin/frameworks?org_id=${a.orgId}`).set(fm.auth).expect(200)).body[0]).toMatchObject({ status: "active", used: B(2) });
    await t.db.query(`update contract_versions set field_values = jsonb_set(field_values, '{تاریخ قرارداد}', '"۱۴۰۵/۰۱/۰۱"') where contract_id = $1`, [mine[0].id]);
    const later = (await t.http.get(`${V}/contracts/${mine[0].id}/preview`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(later.blocks.flatMap((b: any) => b.p ?? b.table.flat(2)).filter((s: any) => s.field === "تاریخ قرارداد").every((s: any) => s.text === "۱۴۰۵/۰۱/۰۱")).toBe(true);
    expect((await t.http.get(`${V}/admin/contracts/${mine[0].id}/file`).set(cm.auth).expect(200)).body.url).toBeTruthy();
    expect((await t.http.get(`${V}/admin/contracts/${mine[0].id}/file`).set(a.admin.auth)).status).toBe(403);
    // the finance roles alone can open the request they pay for, and see their tasks
    for (const s of [fin, fmg]) {
      await t.http.get(`${V}/admin/service-requests/${id}`).set(s.auth).expect(200);
      await t.http.get(`${V}/admin/tasks`).set(s.auth).expect(200);
    }
    const po = (await t.http.get(`${V}/admin/service-requests/${id}/payouts`).set(fin.auth).expect(200)).body;
    expect(po).toMatchObject({ due: B(1), suggested: B(1), fixed: false, purpose: "facility_first", stage: null }); // the contract's first stage
    expect(po.accounts.map((x: any) => x.id)).toEqual([a.acct.id]);

    // payout: finance prepares; a finance manager (never the preparer) approves; finance sends; Cobank confirms
    const before = await balances(fund);
    expect((await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(3) })).body.error.code).toBe("AMOUNT_INVALID");
    expect((await sp(fin, id, "payouts", { bank_account_id: other.acct.id, amount: B(1) })).body.error.code).toBe("ACCOUNT_INVALID");
    const p = (await sp(both, id, "payouts", { bank_account_id: a.acct.id, amount: B(1) }).expect(201)).body;
    expect((await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(1) })).body.error.code).toBe("PAYOUT_OPEN");
    expect((await otp(fin, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`)).status).toBe(403);
    expect((await otp(both, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`)).body.error.code).toBe("SELF_APPROVAL");
    expect((await otp(fmg, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`)).body.status).toBe("approved");
    const held = await balances(fund);
    expect(BigInt(held.available)).toBe(BigInt(before.available) - BigInt(B(1)));
    expect(held.withdrawal_hold).toBe(B(1));
    expect((await otp(fin, null, "POST", `${V}/admin/service-payouts/${p.id}/send`)).body.status).toBe("sent");
    expect(await settle(p.id)).toMatchObject({ completed: 1 });
    expect(await status(id)).toBe("stages"); // half of the approved amount is still unpaid
    expect((await balances(fund)).withdrawal_hold).toBe("0");
    const paid = (await t.http.get(`${V}/service-requests/${id}/payouts`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(paid).toMatchObject([{ status: "completed", amount: B(1) }]);
    expect((await t.db.query(`select body from notifications where org_id = $1 and event_key = 'payout.sent'`, [a.orgId])).rows[0].body).toContain("کد پیگیری");

    // migration 029 opens again what the old rule completed after a part payment, and only that
    const sql = readFileSync(new URL("../src/db/migrations/029_payment_stages.sql", import.meta.url), "utf8");
    const reopen = sql.slice(sql.indexOf("with paid as"));
    await t.db.query(`update service_requests set status = 'completed' where id = $1`, [id]);
    const done = async () => (await t.db.query(`select count(*)::int as n from service_requests where status = 'completed'`)).rows[0].n;
    const n0 = await done();
    await t.db.query(reopen);
    expect(await status(id)).toBe("stages");
    expect(await done()).toBe(n0 - 1);
    await t.db.query(reopen); // nothing left to open
    expect(await done()).toBe(n0 - 1);

    // the next stage (doc 10 C14): asked with OTP and documents, returned, corrected, confirmed for less, paid, then ended
    const S = `${V}/service-requests/${id}/stages`;
    const doc = await uploadDoc(t, a.prep, a.orgId);
    const half = (BigInt(B(1)) / 2n).toString();
    const ask = (over: object = {}) => ({ amount: B(1), spent: B(1), progress_pct: 45, report: "خرید تجهیزات انجام شد و نصب در جریان است.", document_ids: [doc], ...over });
    const x = await company(913);
    expect((await t.http.get(S).set(x.admin.auth).set(x.org)).status).toBe(404);
    expect((await otp(x.admin, x.org, "POST", S, ask())).status).toBe(404);
    expect((await t.http.post(S).set(a.admin.auth).set(a.org).set(idem()).send(ask())).status).toBe(403); // no OTP
    expect((await t.http.get(S).set(a.prep.auth).set(a.org).expect(200)).body).toMatchObject({ approved_amount: B(2), paid: B(1), left: B(1), stages: [], closed: null });
    expect((await otp(a.admin, a.org, "POST", S, ask({ amount: B(2) }))).body.error.code).toBe("AMOUNT_INVALID");
    expect((await otp(a.admin, a.org, "POST", S, ask({ spent: B(2) }))).body.error.code).toBe("SPENT_INVALID");
    expect((await otp(a.admin, a.org, "POST", S, ask({ document_ids: [await uploadDoc(t, x.prep, x.orgId)] }))).body.error.code).toBe("DOCUMENT_INVALID");
    expect((await otp(a.admin, a.org, "POST", S, ask())).body).toMatchObject({ status: "stage_review", stages: [{ seq: 2, status: "submitted" }] });
    expect((await sp(fin, id, "payouts", { bank_account_id: a.acct.id })).body.error.code).toBe("WRONG_STATE");
    expect((await sp(fin, id, "stages/review", { decision: "return", reason: "x" })).status).toBe(403);
    expect((await sp(an, id, "stages/review", { decision: "return" })).body.error.code).toBe("REASON_REQUIRED");
    expect((await sp(an, id, "stages/review", { decision: "return", reason: "فاکتورها ناقص است" }).expect(200)).body.status).toBe("stages");
    const back = (await t.http.get(S).set(a.prep.auth).set(a.org).expect(200)).body;
    expect(back.stages[0]).toMatchObject({ status: "returned", return_reason: "فاکتورها ناقص است" });
    expect(back.stages[0].reviewer).toBeUndefined(); // the reviewer's name and note are the fund's
    expect((await otp(a.admin, a.org, "POST", S, ask())).body.stages).toMatchObject([{ seq: 2, status: "submitted" }]);
    expect((await t.http.get(`${V}/admin/service-requests/${id}/files/${doc}/view`).set(an.auth).expect(200)).body.url).toBeTruthy();
    expect((await sp(an, id, "stages/review", { decision: "approve", amount: B(2), confirmed_pct: 40 })).body.error.code).toBe("ABOVE_REQUEST");
    expect((await sp(an, id, "stages/review", { decision: "approve", amount: half, confirmed_pct: 40, received: [{ kind: "promissory", amount: B(1) }] }).expect(200)).body.status).toBe("stage_approval");
    // the manager's approval: finance waits, the company sees no figures yet, the expert may not approve
    expect((await sp(fin, id, "payouts", { bank_account_id: a.acct.id })).body.error.code).toBe("WRONG_STATE");
    expect((await t.http.get(S).set(a.admin.auth).set(a.org).expect(200)).body.stages[0]).toMatchObject({ status: "submitted", approved_amount: null, confirmed_pct: null });
    expect((await sp(an, id, "stages/decision", { decision: "approve" })).status).toBe(403);
    expect((await sp(cm, id, "stages/decision", { decision: "return" })).body.error.code).toBe("REASON_REQUIRED");
    expect((await sp(cm, id, "stages/decision", { decision: "return", note: "درصد پیشرفت را دوباره بسنجید" }).expect(200)).body).toMatchObject({ status: "stage_review", stages: [{ status: "submitted", manager_note: "درصد پیشرفت را دوباره بسنجید" }] });
    expect(JSON.stringify((await t.http.get(S).set(a.admin.auth).set(a.org).expect(200)).body)).not.toContain("دوباره بسنجید");
    // a credit manager who does the expert's review cannot also approve it; the fund manager can
    await sp(cm, id, "stages/review", { decision: "approve", amount: half, confirmed_pct: 40 }).expect(200);
    expect((await sp(cm, id, "stages/decision", { decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
    expect((await sp(fm, id, "stages/decision", { decision: "approve" }).expect(200)).body).toMatchObject({ status: "payout", stages: [{ status: "approved", approved_amount: half }] });
    expect((await t.http.get(`${V}/admin/registers?kind=collateral`).set(cm.auth).expect(200)).body.filter((r: any) => r.org_id === a.orgId)).toHaveLength(3);
    expect((await t.http.get(`${V}/admin/service-requests/${id}/payouts`).set(fin.auth).expect(200)).body).toMatchObject({ due: half, fixed: true, purpose: "facility_stage", stage: 2 });
    const p2 = (await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(1) }).expect(201)).body;
    expect(p2.amount).toBe(half); // as confirmed, whatever finance types
    await otp(fmg, null, "POST", `${V}/admin/service-payouts/${p2.id}/approve`);
    await otp(fin, null, "POST", `${V}/admin/service-payouts/${p2.id}/send`);
    await settle(p2.id);
    expect((await t.http.get(S).set(a.admin.auth).set(a.org).expect(200)).body).toMatchObject({ status: "stages", left: half, stages: [{ status: "paid", confirmed_pct: 40 }] });
    expect((await otp(a.admin, a.org, "POST", S, ask({ amount: half, progress_pct: 30 }))).body.error.code).toBe("PROGRESS_INVALID");
    expect((await sp(an, id, "stages/close", { reason: "پایان همکاری" })).status).toBe(403);
    expect((await sp(cm, id, "stages/close", { reason: "طرح با همین مبلغ به پایان رسید" }).expect(200)).body).toMatchObject({ status: "completed", closed: { unpaid: half } });
    // only what was paid stays on the credit limit and on the multiple-use contract
    const kept = (BigInt(B(1)) + BigInt(half)).toString();
    expect(String((await t.db.query(`select u.amount_rials from limit_usages u join service_requests r on r.usage_id = u.id where r.id = $1`, [id])).rows[0].amount_rials)).toBe(kept);
    expect((await t.http.get(`${V}/admin/frameworks?org_id=${a.orgId}`).set(fm.auth).expect(200)).body[0].used).toBe(kept);
    expect((await t.db.query(`select count(*)::int as n from notifications where org_id = $1 and action_key = $2 and done_at is null`, [a.orgId, `stage:${id}`])).rows[0].n).toBe(0);
    await t.db.query(`update framework_draws set amount = $2 where request_id = $1`, [id, B(2)]); // the checks below count from the whole draw

    // a later service is drawn from the contract: over what is left it is refused; its release gives the ceiling back
    const next = await toCommittee(a, "internal", B(2), internalWs);
    const opt = (await t.http.get(`${V}/admin/service-requests/${next}/contract-options`).set(fm.auth).expect(200)).body;
    expect(opt.active_services).toMatchObject({ left: B(3) });
    await t.db.query(`update frameworks set ceiling = $2 where id = $1`, [fw.id, B(3)]);
    expect((await sp(fm, next, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract, use_framework: true })).body.error.code).toBe("ABOVE_FRAMEWORK_CEILING");
    await t.db.query(`update frameworks set ceiling = $2 where id = $1`, [fw.id, B(5)]);
    expect((await sp(fm, next, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract, use_framework: true }).expect(200)).body.status).toBe("contract_draft");
    expect((await contracts(next)).contracts.map((c: any) => c.role)).toEqual(["main"]);
    const used = async () => (await t.http.get(`${V}/admin/frameworks?org_id=${a.orgId}`).set(fm.auth).expect(200)).body[0].used;
    expect(await used()).toBe(B(4));
    const usage = (await t.db.query(`select usage_id from service_requests where id = $1`, [next])).rows[0].usage_id;
    await t.http.post(`${V}/admin/limit-usages/${usage}/release`).set(fm.auth).send({ reason: "آزمون آزادسازی" }).expect(200);
    expect(await used()).toBe(B(2));
    // every ledger entry sums to zero
    expect((await t.db.query(`select count(*)::int as n from (select entry_id from journal_lines group by entry_id having sum(amount) <> 0) x`)).rows[0].n).toBe(0);
  });

  it("debt purchase: scoring, committee, rate, cheques with fix and review, contract with the cheques, payout of the price", async () => {
    const a = await company(911);
    const r = await signedLetter(t, a.admin, a.org, "debt", B(2), ["cheque"]);
    expect(r.status).toBe("debt_scoring");
    const id = r.id as string;
    expect((await sp(an, id, "debt-scoring", { ceiling: B(3), max_months: 3, valid_to: plus(tehran(), 30) })).body.error.code).toBe("CEILING_INVALID");
    expect((await sp(an, id, "debt-scoring", { ceiling: B(2), max_months: 3, valid_to: plus(tehran(), 30) }).expect(200)).body.status).toBe("committee");
    expect((await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { values: { "نرخ وجه التزام روزانه": "0.1" } } }).expect(200)).body.status).toBe("debt_rate");
    expect((await sp(an, id, "debt-rate", { monthly_bps: 300 })).status).toBe(403);
    await sp(fm, id, "debt-rate", { monthly_bps: 300 }).expect(200);
    // the company enters its cheques: 16-digit Sayad, due within the months, its own images
    const img = await uploadDoc(t, a.prep, a.orgId);
    const ch = (over: object) => ({ issuer: "شرکت خریدار نمونه", bank: "بانک ملت", sayad: "1234567890123456", due_on: plus(tehran(), 45), amount: B(1), image_ids: [img], ...over });
    const add = (body: object) => t.http.post(`${V}/service-requests/${id}/cheques`).set(a.prep.auth).set(a.org).set(idem()).send(body);
    expect((await add(ch({ due_on: plus(tehran(), 120) }))).body.error.code).toBe("DUE_OUT_OF_RANGE");
    const c1 = (await add(ch({})).expect(201)).body;
    expect((await add(ch({}))).body.error.code).toBe("CHEQUE_DUPLICATE");
    const c2 = (await add(ch({ sayad: "6543210987654321", due_on: plus(tehran(), 75) })).expect(201)).body;
    // isolation: another company neither sees nor touches these cheques
    const x = await company(912);
    expect((await t.http.get(`${V}/service-requests/${id}/debt`).set(x.admin.auth).set(x.org)).status).toBe(404);
    expect((await t.http.post(`${V}/service-requests/${id}/cheques`).set(x.admin.auth).set(x.org).set(idem()).send(ch({ sayad: "1111222233334444" }))).status).toBe(404);
    expect((await t.http.delete(`${V}/service-requests/${id}/cheques/${c1.id}`).set(x.admin.auth).set(x.org)).status).toBe(404);
    expect((await t.http.post(`${V}/service-requests/${id}/cheques/send`).set(a.prep.auth).set(a.org).set(idem()).send({})).status).toBe(403);
    expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/cheques/send`)).body.status).toBe("cheque_review");
    // the expert returns one for a fix (with a reason); the company fixes it and sends again
    expect((await sp(an, id, "cheques/review", { items: [{ id: c1.id, decision: "ok" }] })).body.error.code).toBe("REVIEW_INCOMPLETE");
    expect((await sp(an, id, "cheques/review", { items: [{ id: c1.id, decision: "ok" }, { id: c2.id, decision: "fix" }] })).body.error.code).toBe("REASON_REQUIRED");
    expect((await sp(an, id, "cheques/review", { items: [{ id: c1.id, decision: "ok" }, { id: c2.id, decision: "fix", reason: "تصویر پشت چک خوانا نیست" }] }).expect(200)).body.status).toBe("cheques");
    await t.http.put(`${V}/service-requests/${id}/cheques/${c2.id}`).set(a.prep.auth).set(a.org).send(ch({ sayad: "6543210987654321", due_on: plus(tehran(), 75), amount: B(1) })).expect(200);
    await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/cheques/send`);
    const rev = (await sp(an, id, "cheques/review", { items: [{ id: c2.id, decision: "ok" }] }).expect(200)).body;
    expect(rev.status).toBe("contract_draft");
    // price = face − face × 3% × days ÷ 30, per cheque
    const exp = [45, 75].reduce((s, d) => s + (BigInt(B(1)) - (BigInt(B(1)) * 300n * BigInt(d)) / 300000n), 0n);
    expect(rev.approved_face).toBe(B(2));
    expect(BigInt(rev.approved_price)).toBe(exp);
    const dc = (await contracts(id)).contracts[0];
    expect(dc.template).toBe("debt");
    const rows = dc.fields.find((x: any) => x.label === "شماره چک");
    expect(rows.value).toHaveLength(2);
    expect(await throughSigning(a, id)).toMatchObject({ status: "payout" });
    // paid as signed, though the days to maturity went on
    await t.db.query(`update contracts set terms = jsonb_set(terms, '{price}', to_jsonb($2::text)) where request_id = $1`, [id, (exp - 5n).toString()]);
    expect((await t.http.get(`${V}/admin/service-requests/${id}/payouts`).set(fin.auth).expect(200)).body.due).toBe((exp - 5n).toString());
    await t.db.query(`update contracts set terms = jsonb_set(terms, '{price}', to_jsonb($2::text)) where request_id = $1`, [id, exp.toString()]);
    expect((await t.http.get(`${V}/admin/service-requests/${id}/files/${img}/view`).set(an.auth).expect(200)).body.url).toBeTruthy();
    // the price is fixed: finance cannot change it
    const p = (await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: "1" }).expect(201)).body;
    expect(p.amount).toBe(exp.toString());
    expect((await t.http.get(`${V}/admin/registers?kind=cheques`).set(an.auth).expect(200)).body.filter((x: any) => x.org_id === a.orgId)).toHaveLength(2);
    // the purchased cheques are the only way it is repaid: collected or bounced, once the price is paid (doc 10 C15)
    const debtOut = (cid: string, body: object) => t.http.post(`${V}/admin/debt-cheques/${cid}/outcome`).set(fin.auth).set(idem()).send(body);
    expect((await debtOut(c1.id, { outcome: "collected" })).body.error.code).toBe("WRONG_STATE");
    await otp(fmg, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`);
    await otp(fin, null, "POST", `${V}/admin/service-payouts/${p.id}/send`);
    await settle(p.id);
    expect((await t.http.get(`${V}/service-requests/${id}/repayments`).set(a.admin.auth).set(a.org)).status).toBe(404); // no instalments
    expect((await debtOut(c1.id, { outcome: "collected" })).body.error.code).toBe("DATE_INVALID"); // not due yet
    await t.db.query(`update debt_cheques set due_on = $2 where request_id = $1`, [id, tehran()]);
    await t.http.post(`${V}/admin/jobs/repayments/run`).set(sa.auth).expect(200);
    expect((await t.db.query(`select count(*)::int as n from tasks where linked_id = $1 and workflow_key = 'repay.collect' and status = 'open'`, [id])).rows[0].n).toBe(1);
    await debtOut(c1.id, { outcome: "collected" }).expect(200);
    await debtOut(c2.id, { outcome: "bounced", reason: "کسری موجودی" }).expect(200);
    const used = async () => (await t.db.query(`select u.active from limit_usages u join service_requests r on r.usage_id = u.id where r.id = $1`, [id])).rows[0].active;
    expect(await used()).toBe(true);
    const chase = async () => (await t.db.query(`select count(*)::int as n from tasks where linked_id = $1 and workflow_key = 'repay.serious' and status = 'open'`, [id])).rows[0].n;
    expect(await chase()).toBe(1);
    await debtOut(c2.id, { outcome: "collected" }).expect(200);
    expect(await chase()).toBe(0);
    expect(await used()).toBe(false);
  });

  it("repayment: the contract's instalments, wallet and cheques, late penalty, settlement, collateral back (doc 10 C15)", async () => {
    const a = await company(951);
    const id = await toCommittee(a, "internal", B(2), internalWs);
    const total = (2n * B1 + 1n).toString(); // does not divide by 3: the last instalment takes the remainder
    const values = { ...(await contractInput(t, fm, id, B(2), {}, "ij")).values, "مبلغ جعل (عدد)": total, "تعداد": "3", "دوره تنفس (ماه)": "2", "فاصله اقساط (ماه)": "2", "نرخ وجه التزام روزانه": "1", "مبلغ پرداخت مرحله اول": B(2) };
    await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { template: "ij", values, collateral: [{ kind: "cheque", amount: B(2) }] } }).expect(200);
    expect(await throughSigning(a, id)).toMatchObject({ status: "payout" });
    const L = `${V}/service-requests/${id}/repayments`, AL = `${V}/admin/service-requests/${id}/repayments`;
    expect((await t.http.get(L).set(a.admin.auth).set(a.org)).status).toBe(404); // nothing owed before the money
    const p = (await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(2) }).expect(201)).body;
    await otp(fmg, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`);
    await otp(fin, null, "POST", `${V}/admin/service-payouts/${p.id}/send`);
    await settle(p.id);
    expect(await status(id)).toBe("completed");
    const mine = async () => (await t.http.get(L).set(a.admin.auth).set(a.org).expect(200)).body;
    const l0 = await mine();
    const each = BigInt(total) / 3n;
    expect(l0).toMatchObject({ status: "active", total, repaid: "0", overdue: "0", penalty: "0", late: { kind: "daily", rate: "1" } });
    expect(l0.rows.map((r: any) => r.amount)).toEqual([each.toString(), each.toString(), (BigInt(total) - 2n * each).toString()]);
    // the schedule is what the signed contract prints
    const text = (await t.http.get(`${V}/contracts?request_id=${id}`).set(a.admin.auth).set(a.org).expect(200)).body[0];
    const printed = (await t.http.get(`${V}/contracts/${text.id}/preview`).set(a.admin.auth).set(a.org).expect(200)).body.blocks.flatMap((b: any) => (b.table ?? []).flat(2)).filter((x: any) => x.field === "مبلغ قسط (عدد)").map((x: any) => x.text.replace(/[۰-۹]/g, (c: string) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/\D/g, ""));
    expect(printed).toEqual(l0.rows.map((r: any) => r.amount));
    // isolation and roles
    const x = await company(952);
    expect((await t.http.get(L).set(x.admin.auth).set(x.org)).status).toBe(404);
    expect((await otp(x.admin, x.org, "POST", L, { amount: "1000" })).status).toBe(404);
    expect((await t.http.get(`${V}/repayments`).set(x.admin.auth).set(x.org).expect(200)).body).toEqual([]);
    expect((await t.http.post(L).set(a.admin.auth).set(a.org).set(idem()).send({ amount: "1000" })).status).toBe(403); // no OTP
    expect((await t.http.put(`${AL}/schedule`).set(cm.auth).send({ items: [{ due: plus(tehran(), 30), amount: "5" }] })).body.error.code).toBe("SCHEDULE_FIXED");
    // ten days late on the first instalment: 1 per thousand a day
    const shift = async (days: number) => { const d0 = l0.rows[0].due; const off = Math.round((Date.parse(plus(tehran(), -days)) - Date.parse(d0)) / 86400_000); await t.db.query(`update facility_loans set rows = (select jsonb_agg(jsonb_build_object('due', to_char((r->>'due')::date + $2::int, 'YYYY-MM-DD'), 'amount', r->>'amount')) from jsonb_array_elements($3::jsonb) r) where request_id = $1`, [id, off, JSON.stringify(l0.rows)]); };
    await shift(10);
    const pen = (each * 10n) / 1000n;
    expect(await mine()).toMatchObject({ overdue: each.toString(), penalty: pen.toString(), days_late: 10 });
    const job = async () => (await t.http.post(`${V}/admin/jobs/repayments/run`).set(sa.auth).expect(200)).body;
    await job(); await job(); // a second run repeats nothing
    const notes = async (k: string) => (await t.db.query(`select done_at from notifications where org_id = $1 and event_key = $2 and user_id = $3`, [a.orgId, k, a.admin.userId])).rows;
    expect(await notes("repayment.overdue")).toHaveLength(1);
    expect((await t.db.query(`select count(*)::int as n from tasks where linked_id = $1 and workflow_key = 'repay.overdue' and status = 'open'`, [id])).rows[0].n).toBe(1);
    expect((await t.http.get(`${V}/admin/repayments`).set(fmg.auth).expect(200)).body[0]).toMatchObject({ request_id: id, days_late: 10 });
    // from the wallet: not more than the balance or the debt; the money goes to the fund's wallet
    expect((await otp(a.admin, a.org, "POST", L, { amount: B(3) })).body.error.code).toBe("OVERPAYMENT");
    expect((await otp(a.admin, a.org, "POST", L, { amount: each.toString() })).body.error.code).toBe("INSUFFICIENT_BALANCE");
    await deposit(a, a.acct.iban, 3n * B1);
    const f0 = BigInt((await balances(fund)).available);
    const paid = (await otp(a.admin, a.org, "POST", L, { amount: (each + pen).toString() })).body;
    expect(paid).toMatchObject({ overdue: "0", penalty: "0", penalty_paid: pen.toString(), repaid: each.toString(), next: { seq: 2 } });
    expect(BigInt((await balances(fund)).available) - f0).toBe(each + pen);
    expect((await notes("repayment.overdue"))[0].done_at).toBeTruthy();
    expect((await t.db.query(`select count(*)::int as n from tasks where linked_id = $1 and workflow_key = 'repay.overdue' and status = 'open'`, [id])).rows[0].n).toBe(0);
    // cheques for the other two: recorded once, bounced with a reason, then collected with the bank's date
    const rows = (await mine()).rows;
    const ch = (sayad: string, amount: string, due_on = tehran()) => ({ bank: "بانک ملت", sayad, due_on, amount });
    const c2 = "9000000000000001", c3 = "9000000000000002";
    expect((await sp(fmg, id, "repayments/cheques", { items: [ch(c2, rows[1].amount)] })).status).toBe(403);
    const list = (await sp(an, id, "repayments/cheques", { items: [ch(c2, rows[1].amount), ch(c3, rows[2].amount)] }).expect(200)).body.cheques;
    expect((await sp(an, id, "repayments/cheques", { items: [ch(c2, rows[1].amount)] })).body.error.code).toBe("CHEQUE_DUPLICATE");
    await job();
    expect((await t.db.query(`select count(*)::int as n from tasks where linked_id = $1 and workflow_key = 'repay.collect' and status = 'open'`, [id])).rows[0].n).toBe(1);
    const outcome = (cid: string, body: object, s = fin) => t.http.post(`${V}/admin/instalment-cheques/${cid}/outcome`).set(s.auth).set(idem()).send(body);
    const [k2, k3] = [c2, c3].map((n) => list.find((c: any) => c.sayad === n).id);
    expect((await outcome(k2, { outcome: "collected" }, an)).status).toBe(403);
    expect((await outcome(k2, { outcome: "bounced" })).body.error.code).toBe("REASON_REQUIRED");
    expect((await outcome(k2, { outcome: "collected", on: plus(tehran(), 1) })).body.error.code).toBe("DATE_INVALID");
    await outcome(k2, { outcome: "bounced", reason: "کسری موجودی" }).expect(200);
    expect(await notes("repayment.cheque_bounced")).toHaveLength(1);
    expect((await outcome(k2, { outcome: "collected" }).expect(200)).body).toMatchObject({ remaining: rows[2].amount, status: "active" });
    // the collateral stays until the debt is settled
    const held = (await t.http.get(`${V}/admin/registers?kind=collateral`).set(an.auth).expect(200)).body.find((c: any) => c.org_id === a.orgId && c.status === "held");
    const giveBack = (cid: string) => t.http.post(`${V}/admin/collateral/${cid}/return`).set(an.auth).set(idem()).send({});
    expect((await giveBack(held.id)).body.error.code).toBe("LOAN_NOT_SETTLED");
    const usage = async () => (await t.db.query(`select u.active from limit_usages u join service_requests r on r.usage_id = u.id where r.id = $1`, [id])).rows[0].active;
    expect(await usage()).toBe(true);
    expect((await outcome(k3, { outcome: "collected" }).expect(200)).body).toMatchObject({ remaining: "0", outstanding: "0", status: "settled" });
    expect(await usage()).toBe(false);
    expect(await notes("repayment.settled")).toHaveLength(1);
    expect((await giveBack(held.id).expect(200)).body.status).toBe("returned");
    expect((await otp(a.admin, a.org, "POST", L, { amount: "1000" })).body.error.code).toBe("WRONG_STATE");
    expect((await t.db.query(`select count(*)::int as n from (select entry_id from journal_lines group by entry_id having sum(amount) <> 0) x`)).rows[0].n).toBe(0);
  });

  it("problem loans: call the debt, new dates with the company's consent, forgive the penalty (doc 10 C17)", async () => {
    const a = await company(971), x = await company(962);
    const id = await toCommittee(a, "internal", B(2), internalWs);
    const values = { ...(await contractInput(t, fm, id, B(2), {}, "ij")).values, "مبلغ جعل (عدد)": B(3), "تعداد": "3", "دوره تنفس (ماه)": "2", "فاصله اقساط (ماه)": "2", "نرخ وجه التزام روزانه": "1", "مبلغ پرداخت مرحله اول": B(2) };
    await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { template: "ij", values, collateral: [{ kind: "cheque", amount: B(2) }] } }).expect(200);
    await throughSigning(a, id);
    const p = (await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(2) }).expect(201)).body;
    await otp(fmg, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`);
    await otp(fin, null, "POST", `${V}/admin/service-payouts/${p.id}/send`);
    await settle(p.id);
    const L = `${V}/service-requests/${id}/repayments`;
    const mine = async () => (await t.http.get(L).set(a.admin.auth).set(a.org).expect(200)).body;
    const staff = async () => (await t.http.get(`${V}/admin/service-requests/${id}/repayments`).set(an.auth).expect(200)).body;
    const base = (await mine()).rows;
    // the first instalment `days` late, the others two months apart after it
    const shift = (days: number) => t.db.query(`update facility_loans set rows = (select jsonb_agg(jsonb_build_object('due', to_char((r->>'due')::date + $2::int, 'YYYY-MM-DD'), 'amount', r->>'amount')) from jsonb_array_elements($3::jsonb) r) where request_id = $1`, [id, Math.round((Date.parse(plus(tehran(), -days)) - Date.parse(base[0].due)) / 86400_000), JSON.stringify(base.map((r: any) => ({ due: r.due, amount: r.amount })))]);
    const propose = (s: any, body: object) => sp(s, id, "loan-actions", body);
    const decide = (s: any, aid: string, body: object, w = "") => otp(s, null, "POST", `${V}/admin/loan-actions/${aid}/${w}decision`, body);
    const last = async () => (await staff()).actions[0];
    const tasks = async (k: string) => (await t.db.query(`select count(*)::int as n from tasks where linked_id = $1 and workflow_key = $2 and status = 'open'`, [id, k])).rows[0].n;
    const call = { kind: "call", ground: "late", pay_by: plus(tehran(), 7), reason: "قسط اول پرداخت نشده است" };

    // calling: only when the contract allows it (this one: more than a month late), by another person, with OTP
    await shift(10);
    expect(await staff()).toMatchObject({ callable: false, call_after_months: 1, pre_consent: true });
    expect((await propose(an, call)).body.error.code).toBe("NOT_CALLABLE");
    await shift(40);
    expect((await propose(fin, call)).status).toBe(403);
    expect((await propose(an, { ...call, pay_by: tehran() })).body.error.code).toBe("DATE_INVALID");
    expect((await propose(cm, call).expect(201)).body.actions[0]).toMatchObject({ kind: "call", status: "proposed" });
    expect((await propose(an, call)).body.error.code).toBe("ACTION_OPEN");
    expect(await tasks("loan.decide")).toBe(1);
    expect((await mine()).actions).toEqual([]); // the company does not see a proposal
    const c1 = (await last()).id;
    expect((await t.http.post(`${V}/admin/loan-actions/${c1}/decision`).set(fm.auth).set(idem()).send({ decision: "approve" })).status).toBe(403); // no OTP
    expect((await decide(cm, c1, { decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
    expect((await decide(fm, c1, { decision: "approve" }, "waiver-")).status).toBe(404); // not a waiver
    expect((await decide(fm, c1, { decision: "reject" })).body.error.code).toBe("REASON_REQUIRED");
    expect((await decide(fm, c1, { decision: "reject", note: "یک هفته صبر کنید" })).body.actions[0]).toMatchObject({ status: "rejected", decision_note: "یک هفته صبر کنید" });
    expect(await tasks("loan.decide")).toBe(0);
    await propose(an, call).expect(201);
    const before = await mine();
    const done = (await decide(cm, (await last()).id, { decision: "approve" })).body;
    expect(done).toMatchObject({ called: { pay_by: call.pay_by }, overdue: before.overdue, remaining: before.remaining }); // the rest has a week
    expect(done.rows.map((r: any) => r.due).slice(1)).toEqual([call.pay_by, call.pay_by]);
    expect(await tasks("loan.notice")).toBe(1);
    expect((await mine()).actions).toMatchObject([{ kind: "call", status: "done", reason: call.reason }]);
    const sent = (aid: string, on: string) => t.http.post(`${V}/admin/loan-actions/${aid}/notice`).set(an.auth).set(idem()).send({ on });
    expect((await sent(done.actions[0].id, plus(tehran(), 1))).body.error.code).toBe("DATE_INVALID");
    expect((await sent(done.actions[0].id, tehran()).expect(200)).body.actions[0].notice_on).toBe(tehran());
    expect((await sent(done.actions[0].id, tehran())).body.error.code).toBe("WRONG_STATE");
    expect(await tasks("loan.notice")).toBe(0);
    expect(JSON.stringify(await mine())).not.toContain("یک هفته صبر کنید");
    expect((await propose(an, call)).body.error.code).toBe("ALREADY_CALLED");
    const n0 = async (k: string) => (await t.db.query(`select body, done_at from notifications where org_id = $1 and event_key = $2 and user_id = $3`, [a.orgId, k, a.admin.userId])).rows;
    expect(await n0("loan.called")).toHaveLength(1);
    await t.http.post(`${V}/admin/jobs/repayments/run`).set(sa.auth).expect(200);
    const due = await n0("repayment.due"); // one reminder for the two instalments that now share a date
    expect(due).toHaveLength(1);

    // forgiving: at most the unpaid penalty; the fund manager alone decides
    const pen = BigInt((await mine()).penalty);
    expect(pen > 0n).toBe(true);
    expect((await propose(an, { kind: "waive", amount: (pen + 1n).toString(), reason: "سیل در کارگاه" })).body.error.code).toBe("WAIVER_INVALID");
    await propose(an, { kind: "waive", amount: pen.toString(), reason: "سیل در کارگاه" }).expect(201);
    const w = (await last()).id;
    expect((await decide(cm, w, { decision: "approve" }, "waiver-")).status).toBe(403);
    expect((await decide(fm, w, { decision: "approve" })).status).toBe(404); // not by the other permission
    expect((await decide(fm, w, { decision: "approve" }, "waiver-")).body).toMatchObject({ penalty: "0", penalty_waived: pen.toString() });
    expect((await mine()).actions[0]).toMatchObject({ kind: "waive", reason: null });

    // new dates: they add up to the debt, are approved, and take effect only when the company accepts with OTP
    const left = BigInt((await mine()).remaining), half = left / 2n;
    const items = [{ due: plus(tehran(), 60), amount: half.toString() }, { due: plus(tehran(), 120), amount: (left - half).toString() }];
    const re = { kind: "reschedule", reason: "توافق تازه با شرکت", items };
    expect((await propose(an, { ...re, items: [items[0]] })).body.error).toMatchObject({ code: "SCHEDULE_SUM" });
    expect((await propose(an, { ...re, items: [items[1], items[0]] })).body.error.code).toBe("SCHEDULE_INVALID");
    await propose(an, re).expect(201);
    const r1 = (await last()).id;
    const ans = (s: any, org: any, aid: string, accept: boolean) => otp(s, org, "POST", `${V}/service-requests/${id}/loan-actions/${aid}/answer`, { accept });
    expect((await ans(a.admin, a.org, r1, true)).status).toBe(404); // not offered yet
    expect((await decide(cm, r1, { decision: "approve" })).body.actions[0].status).toBe("offered");
    expect((await mine()).called).toBeTruthy(); // nothing changed yet
    expect((await ans(x.admin, x.org, r1, true)).status).toBe(404); // another company
    expect((await t.http.post(`${V}/service-requests/${id}/loan-actions/${r1}/answer`).set(a.prep.auth).set(a.org).set(idem()).send({ accept: true })).status).toBe(403);
    expect((await ans(a.admin, a.org, r1, false)).body.actions.some((y: any) => y.id === r1)).toBe(false); // declined: gone from its page
    expect((await n0("loan.offer"))[0].done_at).toBeTruthy();
    await propose(an, re).expect(201);
    const r2 = (await last()).id;
    await decide(cm, r2, { decision: "approve" });
    // a payment in between changes the debt, so the offer no longer fits
    await deposit(a, a.acct.iban, 4n * B1);
    await otp(a.admin, a.org, "POST", L, { amount: "1000" });
    expect((await ans(a.admin, a.org, r2, true)).body.error.code).toBe("ACTION_STALE");
    expect((await t.http.post(`${V}/admin/loan-actions/${r2}/cancel`).set(an.auth).set(idem()).send({}).expect(200)).body.actions[0].status).toBe("cancelled");
    items[1].amount = (left - half - 1000n).toString();
    await propose(an, re).expect(201);
    const r3 = (await last()).id;
    await decide(cm, r3, { decision: "approve" });
    const fresh = (await ans(a.admin, a.org, r3, true)).body;
    expect(fresh).toMatchObject({ called: null, overdue: "0", total: base.reduce((s: bigint, r: any) => s + BigInt(r.amount), 0n).toString() });
    expect(fresh.rows.filter((r: any) => r.state !== "paid").map((r: any) => ({ due: r.due, amount: r.amount }))).toEqual(items);
    // paid in full: settled, and an open proposal goes with it
    await otp(a.admin, a.org, "POST", L, { amount: fresh.outstanding });
    expect((await mine()).status).toBe("settled");
    expect((await propose(an, re)).body.error.code).toBe("WRONG_STATE");
    expect(await tasks("loan.notice")).toBe(0);
    await expect(t.db.query(`update loan_actions set decided_by = proposed_by where id = $1`, [r3])).rejects.toThrow(); // the table itself forbids it
  });

  it("flexible repayment: profit first, paid another way, settled by a new facility's payout (doc 10 C18–C20)", async () => {
    const a = await company(981);
    t.cobank.limits.dailyRemaining = 100n * B1; // the tests before this one used the day's limit
    const L = (id: string) => `${V}/service-requests/${id}/repayments`;
    const mine = async (id: string) => (await t.http.get(L(id)).set(a.admin.auth).set(a.org).expect(200)).body;
    const old = await toCommittee(a, "internal", B(2), internalWs);
    const profit = 100_000_001n, total = 2n * B1 + profit, each = profit / 4n;
    const base = (await contractInput(t, fm, old, B(2), {}, "ij")).values as Record<string, string>;
    // the plan gives the count, the grace and the interval
    const { "تعداد": _n, "دوره تنفس (ماه)": _g, "فاصله اقساط (ماه)": _i, ...rest } = base;
    const values = { ...rest, "مبلغ جعل (عدد)": total.toString(), "نرخ وجه التزام روزانه": "1", "مبلغ پرداخت مرحله اول": B(2) };
    const plan = [3, 6, 9, 12].map((month, i) => ({ month, amount: (i < 3 ? each : profit - 3n * each + 2n * B1).toString() }));
    const committee = (id: string, contract: object) => sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { collateral: [{ kind: "cheque", amount: B(2) }], ...contract } });
    const bad = async (contract: object) => (await committee(old, contract)).body.error;
    expect(await bad({ template: "ij", values, plan: plan.slice(1) })).toMatchObject({ code: "PLAN_INVALID", details: { why: "sum" } });
    expect(await bad({ template: "ij", values, plan: [...plan].reverse() })).toMatchObject({ code: "PLAN_INVALID", details: { why: "dates" } });
    expect(await bad({ template: "ii", values: (await contractInput(t, fm, old, B(2), {}, "ii")).values, plan })).toMatchObject({ code: "PLAN_INVALID", details: { why: "template" } });
    await committee(old, { template: "ij", values, plan }).then((r: any) => expect(r.status).toBe(200));
    await throughSigning(a, old);
    const text = (await t.http.get(`${V}/contracts?request_id=${old}`).set(a.admin.auth).set(a.org).expect(200)).body[0];
    const cells = (await t.http.get(`${V}/contracts/${text.id}/preview`).set(a.admin.auth).set(a.org).expect(200)).body.blocks.flatMap((b: any) => (b.table ?? []).flat(2)).filter((x: any) => x.field === "مبلغ قسط (عدد)").map((x: any) => x.text.replace(/[۰-۹]/g, (c: string) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/\D/g, ""));
    expect(cells).toEqual(plan.map((r) => r.amount));
    const pay = async (id: string, body: object) => (await sp(fin, id, "payouts", body)).body;
    const approve = (pid: string) => otp(fmg, null, "POST", `${V}/admin/service-payouts/${pid}/approve`);
    const send = async (pid: string) => { await otp(fin, null, "POST", `${V}/admin/service-payouts/${pid}/send`); await settle(pid); };
    const p1 = await pay(old, { bank_account_id: a.acct.id, amount: B(2) });
    await approve(p1.id); await send(p1.id);
    expect((await mine(old)).rows.map((r: any) => r.amount)).toEqual(plan.map((r) => r.amount));

    // ---- paid another way: a document, two people, and the day it was paid
    await t.db.query(`update facility_loans set rows = (select jsonb_agg(jsonb_build_object('due', to_char($2::date + 90 * (o - 1)::int, 'YYYY-MM-DD'), 'amount', r->>'amount')) from jsonb_array_elements(rows) with ordinality x(r, o)) where request_id = $1`, [old, plus(tehran(), -10)]);
    const due = (await mine(old)).rows[0].due;
    expect((await mine(old)).penalty).not.toBe("0");
    const doc = async (s: Session) => {
      const u = (await sp(s, old, "outside-payments/upload-url", { filename: "resid.pdf", mime: "application/pdf", size: 5 }).expect(200)).body;
      await t.http.put(new URL(u.upload_url).pathname + new URL(u.upload_url).search).set("content-type", "application/pdf").send(Buffer.from("%PDF-")).then(() => undefined, () => undefined);
      await t.db.query(`update documents set status = 'uploaded' where id = $1`, [u.document_id]);
      return u.document_id as string;
    };
    const document_id = await doc(fin);
    const rec = (over: object = {}, s = fin) => sp(s, old, "outside-payments", { amount: each.toString(), paid_on: due, way: "transfer", reference: "ح-۱۲۳", reason: "واریز مستقیم به حساب بانکی صندوق", document_id, ...over });
    expect((await rec({}, an)).status).toBe(403);
    expect((await rec({ paid_on: plus(tehran(), 1) })).body.error.code).toBe("DATE_INVALID");
    expect((await rec({ paid_on: plus(due, -400) })).body.error.code).toBe("DATE_INVALID");
    expect((await rec({ amount: B(3) })).body.error.code).toBe("OVERPAYMENT");
    expect((await rec({ document_id: a.acct.id })).body.error.code).toBe("DOCUMENT_INVALID");
    const wallet = BigInt((await balances(fund)).available);
    const o1 = (await rec().expect(201)).body.outside[0];
    expect((await mine(old)).repaid).toBe("0"); // nothing until it is confirmed
    expect((await mine(old)).outside).toBeUndefined();
    const decide = (s: Session, id: string, body: object) => otp(s, null, "POST", `${V}/admin/outside-payments/${id}/decision`, body);
    expect((await t.http.post(`${V}/admin/outside-payments/${o1.id}/decision`).set(fmg.auth).set(idem()).send({ decision: "approve" })).status).toBe(403); // no OTP
    expect((await decide(fin, o1.id, { decision: "approve" })).status).toBe(403);
    const own = (await rec({}, both).expect(201)).body.outside[0];
    expect((await decide(both, own.id, { decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
    expect((await decide(fmg, own.id, { decision: "reject" })).body.error.code).toBe("REASON_REQUIRED");
    expect((await decide(fmg, own.id, { decision: "reject", note: "دوباره ثبت شده" })).body.outside[0]).toMatchObject({ id: own.id, status: "rejected" });
    const task = async () => (await t.db.query(`select count(*)::int as n from tasks where linked_id = $1 and workflow_key = 'repay.outside' and status = 'open'`, [old])).rows[0].n;
    expect(await task()).toBeGreaterThan(0);
    // paid on its due date, so the ten days' penalty is gone too
    expect((await decide(fmg, o1.id, { decision: "approve" })).body).toMatchObject({ repaid: each.toString(), overdue: "0", penalty: "0", status: "active" });
    expect(await task()).toBe(0);
    expect((await mine(old)).payments[0]).toMatchObject({ method: "outside", way: "transfer", reference: "ح-۱۲۳", paid_on: due });
    expect(BigInt((await balances(fund)).available)).toBe(wallet); // no wallet money moved
    expect((await decide(fmg, o1.id, { decision: "approve" })).body.error.code).toBe("WRONG_STATE");
    const o3 = (await rec().expect(201)).body.outside[0];
    expect((await t.http.post(`${V}/admin/outside-payments/${o3.id}/cancel`).set(fin.auth).set(idem()).send({}).expect(200)).body.outside[0].status).toBe("cancelled");
    expect((await t.http.get(`${V}/admin/outside-payments/${o1.id}/file`).set(an.auth).expect(200)).body.url).toBeTruthy();
    expect((await t.db.query(`select 1 from notifications where org_id = $1 and event_key = 'repayment.recorded'`, [a.orgId])).rows.length).toBeGreaterThan(0);

    // ---- a company with a debt asks for a new facility; its payout settles part of the old one
    const next = async () => {
      const id = await toCommittee(a, "internal", B(2), internalWs);
      const v = (await contractInput(t, fm, id, B(2), {}, "ij")).values;
      await committee(id, { template: "ij", values: { ...v, "مبلغ جعل (عدد)": B(2), "تعداد": "2", "مبلغ پرداخت مرحله اول": B(2) } }).then((r: any) => expect(r.status).toBe(200));
      await throughSigning(a, id);
      return id;
    };
    const n1 = await next();
    const offer = (await t.http.get(`${V}/admin/service-requests/${n1}/payouts`).set(fin.auth).expect(200)).body.loans;
    expect(offer).toMatchObject([{ request_id: old, max: (total - each).toString() }]);
    const x = await company(982);
    expect((await pay(n1, { bank_account_id: a.acct.id, amount: B(2), settle: { request_id: n1, amount: B(1) } })).error.code).toBe("NOT_FOUND");
    expect((await pay(n1, { bank_account_id: a.acct.id, amount: B(1), settle: { request_id: old, amount: B(2) } })).error.code).toBe("SETTLE_INVALID");
    expect((await pay(n1, { amount: B(2), settle: { request_id: old, amount: B(1) } })).error.code).toBe("ACCOUNT_INVALID"); // the rest needs an account
    const p2 = await pay(n1, { bank_account_id: a.acct.id, amount: B(2), settle: { request_id: old, amount: B(1) } });
    expect(p2).toMatchObject({ amount: B(2), settle_amount: B(1), bank_amount: B(1) });
    // what this payout will settle cannot be paid twice meanwhile
    await deposit(a, a.acct.iban, 3n * B1);
    expect((await otp(a.admin, a.org, "POST", L(old), { amount: (total - each).toString() })).body.error).toMatchObject({ code: "OVERPAYMENT", details: { max: (total - each - B1).toString() } });
    const before = BigInt((await balances(fund)).available);
    await approve(p2.id);
    expect(before - BigInt((await balances(fund)).available)).toBe(B1); // only the bank's part is held
    expect((await mine(old)).payments).toHaveLength(1);
    await send(p2.id);
    expect(await status(n1)).toBe("completed");
    expect(before - BigInt((await balances(fund)).available)).toBe(B1);
    expect(await mine(old)).toMatchObject({ repaid: (each + B1).toString(), status: "active" });
    expect((await mine(old)).payments.find((q: any) => q.method === "facility")).toMatchObject({ amount: B(1), from_id: n1 });
    expect(await mine(n1)).toMatchObject({ total: B(2), paid_out: B(2) }); // the new debt is the whole facility
    expect((await t.http.get(`${V}/service-requests/${n1}/payouts`).set(a.admin.auth).set(a.org).expect(200)).body[0]).toMatchObject({ bank_amount: B(1), settle_amount: B(1) });

    // ---- the whole of a payout may settle a debt: no bank transfer, and the old facility is settled
    await otp(a.admin, a.org, "POST", L(n1), { amount: B(2) });
    const n2 = await next();
    const left = BigInt((await mine(old)).outstanding);
    const p3 = await pay(n2, { bank_account_id: a.acct.id, amount: left.toString(), settle: { request_id: old, amount: left.toString() } });
    expect(p3).toMatchObject({ bank_amount: "0", iban: null });
    const hold = BigInt((await balances(fund)).available);
    expect((await approve(p3.id)).body.status).toBe("completed");
    expect(BigInt((await balances(fund)).available)).toBe(hold);
    expect(await mine(old)).toMatchObject({ outstanding: "0", status: "settled" });
    expect(await status(n2)).toBe("stages"); // part of the new facility is still to be paid
    expect((await t.db.query(`select count(*)::int as n from (select entry_id from journal_lines group by entry_id having sum(amount) <> 0) x`)).rows[0].n).toBe(0);
    // another company never sees or settles it
    expect((await t.http.get(L(old)).set(x.admin.auth).set(x.org)).status).toBe(404);
    const xn = await toCommittee(x, "internal", B(2), internalWs);
    await committee(xn, { template: "ij", values: { ...(await contractInput(t, fm, xn, B(2), {}, "ij")).values, "مبلغ جعل (عدد)": B(2), "تعداد": "2", "مبلغ پرداخت مرحله اول": B(2) } });
    await throughSigning(x, xn);
    expect((await pay(xn, { bank_account_id: x.acct.id, amount: B(2), settle: { request_id: n2, amount: "1000" } })).error.code).toBe("NOT_FOUND");
  });

  it("a contract made from a library type: its text, its rules, and the version it was made from (doc 10 C22)", async () => {
    const T = `${V}/admin/contract-types`, a = await company(991);
    const post = (s: Session, path: string, body: object = {}) => t.http.post(`${T}${path}`).set(s.auth).set(idem()).send(body);
    const approve = async (tid: string) => { const v = (await t.http.get(`${T}/${tid}`).set(fm.auth).expect(200)).body.open; await post(cm, `/${tid}/draft/submit`).expect(200); expect((await otp(fm, null, "POST", `${T}/${tid}/decision`, { revision: v.revision, decision: "approve" })).status).toBe(200); };
    const add = async (tid: string, version: number, text: string) => {
      const x = (await t.http.get(`${T}/${tid}/versions/${version}/text`).set(cm.auth).expect(200)).body.paragraphs.find((y: any) => y.editable && y.text.length > 80);
      const rev = (await t.http.get(`${T}/${tid}`).set(cm.auth)).body.open.revision;
      await post(cm, `/${tid}/draft/edits`, { revision: rev, edit: { op: "add", after: x.i, text } }).expect(200);
    };
    const tid = (await post(cm, "", { copy_of: "ij", base: "ij", title: "جعاله‌ی فصلی" }).expect(201)).body.id;
    const id = await toCommittee(a, "internal", B(2), internalWs);
    const contract = async () => ({ template: tid, values: { ...(await contractInput(t, fm, id, B(2), {}, "ij")).values, "مبلغ جعل (عدد)": B(2), "تعداد": "2", "مبلغ پرداخت مرحله اول": B(2) }, collateral: [{ kind: "cheque", amount: B(2) }] });
    const decide = async () => sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: await contract() });
    expect((await decide()).body.error.code).toBe("TEMPLATE_NOT_ALLOWED"); // not approved yet
    await add(tid, 1, "تبصره‌ی نسخه‌ی یک با «کد طرح ویژه».");
    const o0 = (await t.http.get(`${T}/${tid}`).set(cm.auth)).body.open;
    await t.http.put(`${T}/${tid}/draft`).set(cm.auth).send({ revision: o0.revision, title: "جعاله‌ی فصلی", rules: { ...o0.rules, call_after_months: 0, guarantors_consented: false, late_payment: "pro_rata" } }).expect(200);
    await approve(tid);
    expect((await t.http.get(`${V}/admin/service-requests/${id}/contract-options`).set(fm.auth).expect(200)).body.templates.map((x: any) => x.title)).toContain("جعاله‌ی فصلی");
    expect((await decide()).status).toBe(200);
    // the type changes while this contract is a draft: the contract keeps version 1
    await post(cm, `/${tid}/versions`).expect(201);
    await add(tid, 2, "تبصره‌ی نسخه‌ی دو.");
    await approve(tid);
    const c = (await contracts(id)).contracts[0];
    expect(c).toMatchObject({ title: "جعاله‌ی فصلی", template_version: 1 });
    expect(c.fields.find((f: any) => f.label === "کد طرح ویژه")).toMatchObject({ source: "manual", missing: true, editable: true });
    await throughSigning(a, id);
    const seen = (await t.http.get(`${V}/contracts/${c.id}/preview`).set(a.admin.auth).set(a.org).expect(200)).body, text = JSON.stringify(seen.blocks);
    expect(text).toContain("تبصره‌ی نسخه‌ی یک");
    expect(text).toContain("نمونه کد طرح ویژه");
    expect(text).not.toContain("نسخه‌ی دو");
    t.cobank.limits.dailyRemaining = 100n * B1;
    const p = (await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(2) })).body;
    await otp(fmg, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`);
    await otp(fin, null, "POST", `${V}/admin/service-payouts/${p.id}/send`);
    await settle(p.id);
    expect((await t.http.get(`${V}/admin/service-requests/${id}/repayments`).set(an.auth).expect(200)).body).toMatchObject({ call_after_months: 0, pre_consent: false });
    expect((await t.db.query(`select pro_rata from facility_loans where request_id = $1`, [id])).rows[0].pro_rata).toBe(true);
  });

  it("one company's text: clauses changed before signing, values locked, another person reads the difference (doc 10 C23)", async () => {
    const a = await company(995);
    const id = await toCommittee(a, "internal", B(2), internalWs);
    const values = { ...(await contractInput(t, fm, id, B(2), {}, "ij")).values, "مبلغ جعل (عدد)": B(2), "تعداد": "2", "مبلغ پرداخت مرحله اول": B(2) };
    await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { template: "ij", values, collateral: [{ kind: "cheque", amount: B(2) }] } }).expect(200);
    const cid = (await contracts(id)).contracts[0].id, C = `${V}/admin/contracts/${cid}`;
    const read = async () => (await t.http.get(`${C}/text`).set(an.auth).expect(200)).body;
    const edit = (s: Session, revision: number, e: object) => t.http.post(`${C}/text/edits`).set(s.auth).set(idem()).send({ revision, edit: e });
    const t0 = await read();
    expect(t0).toMatchObject({ revision: 0, own: false, changes: [] });
    const free = t0.paragraphs.find((p: any) => p.editable && p.text.length > 80 && !p.text.includes("«")), money = t0.paragraphs.find((p: any) => p.editable && p.locked.includes("مبلغ جعل (عدد)"));
    expect((await edit(fin, 0, { op: "delete", i: free.i })).status).toBe(403);
    expect((await t.http.get(`${C}/text`).set(a.admin.auth).set(a.org)).status).toBe(403);
    // the committee's amounts stay: not typed over, not removed with their clause
    expect((await edit(an, 0, { op: "set", i: money.i, text: money.text.replace("«مبلغ جعل (عدد)»", "۵۰۰") })).body.error).toMatchObject({ code: "TEXT_LOCKED", details: { fields: ["مبلغ جعل (عدد)"] } });
    expect((await edit(an, 0, { op: "delete", i: money.i })).body.error.code).toBe("TEXT_LOCKED");
    expect((await edit(an, 0, { op: "set", i: t0.paragraphs.find((p: any) => p.table).i, text: "x" })).body.error.code).toBe("TEXT_INVALID");
    const clause = "تبصره‌ی ویژه: شرکت گزارش «دوره گزارش» را به صندوق می‌دهد.";
    const t1 = (await edit(an, 0, { op: "add", after: free.i, text: clause }).expect(200)).body;
    expect(t1).toMatchObject({ revision: 1, own: true, changes: [{ op: "add", to: clause }] });
    expect((await edit(an, 0, { op: "delete", i: free.i })).body.error.code).toBe("TEXT_CHANGED");
    // words around a locked value may change
    expect((await edit(an2, 1, { op: "set", i: t1.paragraphs.find((p: any) => p.locked.includes("مبلغ جعل (عدد)") && p.editable).i, text: `${money.text} (طبق مصوبه)` }).expect(200)).body.changes).toHaveLength(2);
    const c1 = (await contracts(id)).contracts[0];
    expect(c1.text_changes).toHaveLength(2);
    expect(c1.fields.find((f: any) => f.label === "دوره گزارش" )).toMatchObject({ missing: true, editable: true }); // the expert fills it
    const own = (await read()).paragraphs.find((p: any) => p.text.includes("دوره گزارش"));
    expect(own.locked).toEqual([]);
    // back to the standard, then the clause again: the version must follow the text
    expect((await t.http.post(`${C}/text/reset`).set(an.auth).set(idem()).send({ revision: 2 }).expect(200)).body).toMatchObject({ own: false, changes: [], revision: 3 });
    const fill = async () => { const c = (await contracts(id)).contracts[0]; await t.http.put(C).set(an.auth).send({ values: Object.fromEntries(c.fields.filter((f: any) => f.missing && f.editable).map((f: any) => [f.label, `نمونه ${f.label}`])) }).expect(200); };
    await fill();
    await t.http.post(`${C}/versions`).set(an.auth).set(idem()).send({}).expect(201);
    await edit(cm, 3, { op: "add", after: free.i, text: "تبصره‌ی ویژه: گزارش هر سه ماه داده می‌شود." }).expect(200);
    expect((await sp(an, id, "contracts/submit")).body.error.code).toBe("VERSION_OUTDATED");
    await t.http.post(`${C}/versions`).set(an.auth).set(idem()).send({}).expect(201);
    await sp(an, id, "contracts/submit").expect(200);
    expect((await edit(an, 4, { op: "delete", i: free.i })).body.error.code).toBe("WRONG_STATE");
    // who changed a clause does not approve the contract, though someone else sent it
    expect((await sp(cm, id, "contracts/decision", { decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
    const cm3 = await staff(t, "09358880031", "credit_manager");
    expect((await sp(cm3, id, "contracts/decision", { decision: "approve" }).expect(200)).body.status).toBe("signing");
    const seen = (await t.http.get(`${V}/contracts/${cid}/preview`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(JSON.stringify(seen.blocks)).toContain("گزارش هر سه ماه داده می‌شود");
    // the standard text and other companies' contracts are untouched
    expect((await t.http.get(`${V}/admin/contract-types/ij`).set(an.auth).expect(200)).body.versions).toHaveLength(1);
  });

  it("«الحاقیه»: a signed contract changes only by an addendum both sides sign (doc 10 C25)", async () => {
    const a = await company(997), x = await company(998);
    t.cobank.limits.dailyRemaining = 100n * B1;
    const id = await toCommittee(a, "internal", B(2), internalWs);
    const values = { ...(await contractInput(t, fm, id, B(2), {}, "ij")).values, "مبلغ جعل (عدد)": B(2), "تعداد": "2", "مبلغ پرداخت مرحله اول": B(2) };
    await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { template: "ij", values, collateral: [{ kind: "cheque", amount: B(2) }] } }).expect(200);
    const cid = (await contracts(id)).contracts[0].id, AC = `${V}/admin/contracts/${cid}/addenda`, AA = `${V}/admin/addenda`;
    const base = { title: "گزارش سه‌ماهه", reason: "درخواست شرکت در جلسه", clauses: [{ op: "add", text: "شرکت هر سه ماه گزارش «پیشرفت» می‌دهد." }] as object[], in_person: true, guarantors_ok: false };
    const create = (s: Session, over: object = {}) => t.http.post(AC).set(s.auth).set(idem()).send({ ...base, ...over });
    const post = (s: Session, aid: string, act: string, body: object = {}) => t.http.post(`${AA}/${aid}/${act}`).set(s.auth).set(idem()).send(body);
    const read = async () => (await t.http.get(AC).set(an.auth).expect(200)).body;
    expect((await create(an)).body.error.code).toBe("CONTRACT_NOT_FINAL"); // before signing, the text itself is changed
    await throughSigning(a, id);
    const file0 = (await contracts(id)).contracts[0].document_id;

    // ---- a clause added and one replaced; returned, approved by another person, declined, then a new one signed
    const ps = (await read()).paragraphs, late = ps.find((p: any) => p.text.length > 80 && !p.locked.length), money = ps.find((p: any) => p.locked.includes("مبلغ جعل (عدد)"));
    expect(money.text).not.toContain("«مبلغ"); // the contract as signed, with its values
    expect((await create(an, { clauses: [] })).body.error.code).toBe("ADDENDUM_EMPTY");
    expect((await create(an, { clauses: [{ op: "remove", i: 4999 }] })).body.error.code).toBe("CLAUSE_INVALID");
    expect((await create(an, { valid_to: plus(tehran(), 500) })).body.error.code).toBe("NOT_A_FRAMEWORK");
    expect((await create(fin)).status).toBe(403);
    const one = (await create(an, { clauses: [...base.clauses, { op: "replace", i: late.i, text: "متن تازه‌ی بند" }] }).expect(201)).body.addenda[0];
    expect(one).toMatchObject({ seq: 1, status: "draft", clauses: [{ op: "add" }, { op: "replace", was: late.text }] });
    expect((await create(an)).body.error.code).toBe("ADDENDUM_OPEN");
    const put = (s: Session, aid: string, revision: number, over: object = {}) => t.http.put(`${AA}/${aid}`).set(s.auth).send({ ...base, ...over, revision });
    await put(cm, one.id, 1).expect(200); // the credit manager also works on it, so may not approve it
    expect((await put(an, one.id, 1)).body.error.code).toBe("ADDENDUM_CHANGED");
    await post(an, one.id, "submit").expect(200);
    const cm4 = await staff(t, "09358880041", "credit_manager");
    const decide = (s: Session, aid: string, body: object) => otp(s, null, "POST", `${AA}/${aid}/decision`, body);
    expect((await post(cm4, one.id, "decision", { revision: 2, decision: "approve" })).status).toBe(403); // no OTP
    expect((await decide(cm, one.id, { revision: 2, decision: "approve" })).body.error.code).toBe("SELF_APPROVAL");
    expect((await decide(cm4, one.id, { revision: 2, decision: "return" })).body.error.code).toBe("NOTE_REQUIRED");
    expect((await decide(cm4, one.id, { revision: 2, decision: "return", note: "روشن‌تر" }).then((r: any) => r.body)).addenda[0]).toMatchObject({ status: "draft", return_note: "روشن‌تر" });
    const mine = async (s = a) => (await t.http.get(`${V}/contracts/${cid}/addenda`).set(s.admin.auth).set(s.org)).body;
    expect(await mine()).toEqual([]);
    await post(an, one.id, "submit").expect(200);
    expect((await decide(cm4, one.id, { revision: 2, decision: "approve" }).then((r: any) => r.body)).addenda[0].status).toBe("published");
    const seen = (await t.http.get(`${V}/addenda/${one.id}/preview`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(JSON.stringify(seen.blocks)).toContain("شرکت هر سه ماه گزارش «پیشرفت» می‌دهد.");
    expect([seen.reason, seen.editors]).toEqual([undefined, undefined]); // the fund's own notes stay inside
    // the Word file says the same, in the contract's own page
    const doc = async (aid: string) => { const d = (await t.db.query(`select storage_key from documents d join contract_addenda y on y.document_id = d.id where y.id = $1`, [aid])).rows[0]; return docxText((await t.storage.getObject(d.storage_key))!); };
    expect(await doc(one.id)).toContain("شرکت هر سه ماه گزارش «پیشرفت» می‌دهد.");
    expect((await t.http.get(`${V}/addenda/${one.id}/preview`).set(x.admin.auth).set(x.org)).status).toBe(404);
    const answer = (s: typeof a, aid: string, body: object) => otp(s.admin, s.org, "POST", `${V}/addenda/${aid}/answer`, body);
    expect((await answer(x, one.id, { accept: true })).status).toBe(404);
    // taken back before the company answers; its file is no longer the company's
    expect((await post(an, one.id, "recall").expect(200)).body.addenda[0]).toMatchObject({ status: "draft", document_id: null });
    expect((await t.http.get(`${V}/addenda/${one.id}/preview`).set(a.admin.auth).set(a.org)).status).toBe(404);
    await post(an, one.id, "submit").expect(200);
    await decide(cm4, one.id, { revision: 3, decision: "approve" });
    expect((await answer(a, one.id, { accept: false })).body.error.code).toBe("NOTE_REQUIRED");
    expect((await answer(a, one.id, { accept: false, note: "گزارش شش‌ماهه کافی است" })).body[0]).toMatchObject({ status: "declined" });
    expect((await answer(a, one.id, { accept: true })).body.error.code).toBe("WRONG_STATE");

    const go = async (over: object) => {
      const made = (await create(an, over).expect(201)).body.addenda.at(-1);
      await post(an, made.id, "submit").expect(200);
      await decide(cm4, made.id, { revision: 1, decision: "approve" });
      return made;
    };
    const two = await go({ clauses: [{ op: "add", text: "شرکت هر شش ماه گزارش می‌دهد." }] });
    expect(two.seq).toBe(1); // the declined one was never in force
    expect((await answer(a, two.id, { accept: true })).body.at(-1).status).toBe("signed");
    // the time is booked as for the contract: proposed, refused, proposed again, picked; other companies see nothing
    const days = await workdays(3), at = (d: string) => ({ date: d, from: "10:00", to: "11:00" });
    const slot = (s: typeof a, aid: string, body: object) => t.http.post(`${V}/addenda/${aid}/slot`).set(s.admin.auth).set(s.org).set(idem()).send(body);
    expect((await post(an, two.id, "in-person", { on: tehran() })).body.error.code).toBe("WRONG_STATE");
    expect((await slot(a, two.id, { index: 0 })).body.error.code).toBe("WRONG_STATE");
    expect((await post(an, two.id, "slots", { slots: [at(friday()), at(days[0])] })).body.error.code).toBe("SLOTS_INVALID");
    expect((await post(fin, two.id, "slots", { slots: [at(days[0]), at(days[1])] })).status).toBe(403);
    expect((await post(an, two.id, "slots", { slots: [at(days[0]), at(days[1])], place: "دفتر صندوق" }).expect(200)).body.addenda.at(-1)).toMatchObject({ status: "slot_pick", slots: { place: "دفتر صندوق" } });
    expect((await create(an)).body.error.code).toBe("ADDENDUM_OPEN");
    expect((await slot(x, two.id, { index: 0 })).status).toBe(404);
    expect((await slot(a, two.id, {})).body.error.code).toBe("SLOT_REQUIRED");
    expect((await slot(a, two.id, { index: 3 })).body.error.code).toBe("SLOT_INVALID");
    expect((await slot(a, two.id, { none: true, note: "هفته‌ی بعد" }).expect(200)).body.at(-1).status).toBe("signed");
    await post(an, two.id, "slots", { slots: [at(days[1]), at(days[2])] }).expect(200);
    expect((await slot(a, two.id, { index: 1 }).expect(200)).body.at(-1)).toMatchObject({ status: "in_person", slot_chosen: 1 });
    const asked = (await t.db.query(`select done_at from notifications where org_id = $1 and event_key = 'addendum.slots'`, [a.orgId])).rows;
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.every((n: any) => n.done_at !== null)).toBe(true);
    const meet = async (aid: string) => { await post(an, aid, "slots", { slots: [at(days[0]), at(days[1])] }).expect(200); await slot(a, aid, { index: 0 }).expect(200); };
    expect((await post(an, two.id, "in-person", { on: plus(tehran(), 1) })).body.error.code).toBe("DATE_INVALID");
    expect((await post(an, two.id, "in-person", { on: tehran() }).expect(200)).body.addenda.at(-1)).toMatchObject({ status: "final", final_on: tehran() });
    expect((await contracts(id)).contracts[0]).toMatchObject({ status: "final", document_id: file0 }); // the contract itself is untouched

    // ---- new instalments: the unpaid debt only, from the company's signature
    const p = (await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(2) })).body;
    expect((await create(an, { clauses: [], items: [{ due: plus(tehran(), 90), amount: B(2) }] })).body.error.code).toBe("WRONG_STATE"); // not paid out yet
    await otp(fmg, null, "POST", `${V}/admin/service-payouts/${p.id}/approve`);
    await otp(fin, null, "POST", `${V}/admin/service-payouts/${p.id}/send`);
    await settle(p.id);
    const loan = async () => (await t.http.get(`${V}/service-requests/${id}/repayments`).set(a.admin.auth).set(a.org).expect(200)).body;
    const items = [{ due: plus(tehran(), 200), amount: B(1) }, { due: plus(tehran(), 400), amount: B(1) }];
    expect((await read()).loan).toMatchObject({ remaining: B(2), blocked: null, pre_consent: true });
    expect((await create(an, { clauses: [], items: items.slice(1) })).body.error.code).toBe("SCHEDULE_SUM");
    expect((await create(an, { clauses: [], items: [{ due: tehran(), amount: B(2) }] })).body.error.code).toBe("DATE_INVALID");
    const three = await go({ title: "تمدید قسط‌ها", clauses: [], items });
    expect(three.seq).toBe(2);
    const actions = (kind: object) => sp(an, id, "loan-actions", kind);
    expect((await actions({ kind: "reschedule", reason: "آزمون آزمون", items })).body.error.code).toBe("ADDENDUM_OPEN");
    // the company pays before it signs: the text no longer states its debt
    await deposit(a, a.acct.iban, 2n * B1);
    const pay = (n: bigint) => otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/repayments`, { amount: n.toString() });
    await pay(B1 / 2n);
    expect((await answer(a, three.id, { accept: true })).body.error.code).toBe("SCHEDULE_SUM");
    await post(an, three.id, "recall").expect(200);
    const left = [{ due: items[0].due, amount: (B1 / 2n).toString() }, items[1]];
    await put(an, three.id, 2, { title: "تمدید قسط‌ها", clauses: [], items: left }).expect(200);
    await post(an, three.id, "submit").expect(200);
    await decide(cm4, three.id, { revision: 3, decision: "approve" });
    expect(await doc(three.id)).toMatch(/زمان‌بندی تازه‌ی اقساط/);
    await answer(a, three.id, { accept: true });
    expect((await loan()).next.due).not.toBe(items[0].due); // not in force before the signing in person
    await meet(three.id);
    expect((await actions({ kind: "reschedule", reason: "آزمون آزمون", items })).body.error.code).toBe("ADDENDUM_OPEN"); // still open while waiting for the meeting
    await pay(B1 / 4n); // paid between the two signatures: it counts for the new instalments
    await post(an, three.id, "in-person", { on: tehran() }).expect(200);
    const after = await loan();
    expect(after.rows.filter((r: any) => r.state !== "paid").map((r: any) => [r.due, (BigInt(r.amount) - BigInt(r.paid)).toString()])).toEqual([[items[0].due, (B1 / 4n).toString()], [items[1].due, B(1)]]);
    expect(after.remaining).toBe((B1 + B1 / 4n).toString());
    // without a signing in person it is in force at once
    const four = await go({ clauses: [{ op: "remove", i: late.i }], in_person: false });
    expect((await answer(a, four.id, { accept: true })).body.at(-1)).toMatchObject({ status: "final", seq: 3 });
    expect((await t.db.query(`select 1 from notifications where org_id = $1 and event_key = 'addendum.final'`, [a.orgId])).rows).toHaveLength(3);
    expect((await t.db.query(`select 1 from tasks where linked_type = 'contract' and linked_id = $1 and status = 'open'`, [cid])).rows).toHaveLength(0);
  });

  it("guarantee: multiple-use contract (gm), activation, deposit and fee from the wallet, issue, a second guarantee under it, return", async () => {
    const a = await company(921);
    await deposit(a, a.acct.iban, 5n * B1);
    const id = await toCommittee(a, "guarantee", B(2), (doc) => guaranteeWs(doc));
    const gmValues = { "سقف ضمانت‌نامه‌ها (عدد)": B(3), "درصد سپرده قرض‌الحسنه": "10", "نرخ کارمزد سالانه": "2", "درصد سپرده جایگزین کارمزد": "20", "نرخ وجه التزام روزانه": "0.1" };
    await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(1), contract: { values: gmValues }, framework: { kind: "guarantee", ceiling: B(3), valid_to: plus(tehran(), 365) } }).expect(200);
    const list = await contracts(id);
    expect(list.contracts.map((c: any) => [c.template, c.role])).toEqual([["gm", "framework"]]);
    expect(await throughSigning(a, id)).toMatchObject({ status: "activation" });
    const fw = (await contracts(id)).contracts[0].framework;
    await otp(fm, null, "POST", `${V}/admin/frameworks/${fw.id}/activate`);
    expect(await status(id)).toBe("deposit");
    // deposit 10% and the annual fee (2%, 12 months) from the wallet with OTP; the deposit is held
    const g = (await t.http.get(`${V}/service-requests/${id}/guarantee`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(g).toMatchObject({ amount: B(1), deposit: String(BigInt(B(1)) / 10n), fee: String((BigInt(B(1)) * 200n * 12n) / 120000n), status: "pending_payment" });
    const x = await company(922);
    expect((await t.http.get(`${V}/service-requests/${id}/guarantee`).set(x.admin.auth).set(x.org)).status).toBe(404);
    expect((await otp(x.admin, x.org, "POST", `${V}/service-requests/${id}/guarantee/pay`)).status).toBe(404);
    expect((await t.http.get(`${V}/frameworks`).set(x.admin.auth).set(x.org).expect(200)).body).toEqual([]);
    const w0 = await balances(a);
    expect((await t.http.post(`${V}/service-requests/${id}/guarantee/pay`).set(a.admin.auth).set(a.org).set(idem()).send({})).status).toBe(403); // OTP required
    expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/guarantee/pay`)).body.status).toBe("paid");
    const w1 = await balances(a);
    expect(BigInt(w0.available) - BigInt(w1.available)).toBe(BigInt(g.deposit) + BigInt(g.fee));
    expect(w1.guarantee_deposit).toBe(g.deposit); // shown in the wallet while it is held
    expect(BigInt(w0.total) - BigInt(w1.total)).toBe(BigInt(g.fee));
    expect((await sp(an, id, "guarantee/issue", { guarantee_no: "G-1405-0001" }).expect(200)).body.status).toBe("issued");
    expect(await status(id)).toBe("completed");
    expect((await t.http.get(`${V}/frameworks`).set(a.admin.auth).set(a.org).expect(200)).body[0]).toMatchObject({ status: "active", used: B(1) });

    // a second guarantee under the contract: no letter, no worksheet review, no contract — the ceiling is checked
    const doc = await uploadDoc(t, a.prep, a.orgId);
    expect((await otp(a.admin, a.org, "POST", `${V}/frameworks/${fw.id}/guarantees`, { worksheet: guaranteeWs(doc, { gAmount: B(3) }) })).body.error.code).toBe("ABOVE_FRAMEWORK_CEILING");
    const second = (await otp(a.admin, a.org, "POST", `${V}/frameworks/${fw.id}/guarantees`, { worksheet: guaranteeWs(doc, { gAmount: B(1) }) })).body;
    expect(second.status).toBe("fw_check");
    expect((await sp(an, second.id, "fw-check").expect(200)).body.status).toBe("deposit");
    await otp(a.admin, a.org, "POST", `${V}/service-requests/${second.id}/guarantee/pay`);
    await sp(an, second.id, "guarantee/issue", { guarantee_no: "G-1405-0002" }).expect(200);
    expect((await t.http.get(`${V}/frameworks`).set(a.admin.auth).set(a.org).expect(200)).body[0].used).toBe(B(2));
    expect((await t.db.query(`select count(*)::int as n from contracts where request_id = $1`, [second.id])).rows[0].n).toBe(0);

    // the first one comes back: deposit to the wallet, usage and draw released
    const gl = (await t.http.get(`${V}/admin/guarantees?org_id=${a.orgId}`).set(an.auth).expect(200)).body;
    const first = gl.find((x: any) => x.guarantee_no === "G-1405-0001");
    const w2 = await balances(a);
    await t.http.post(`${V}/admin/guarantees/${first.id}/return`).set(an.auth).set(idem()).send({}).expect(200);
    expect(BigInt((await balances(a)).available) - BigInt(w2.available)).toBe(BigInt(g.deposit));
    expect((await t.http.get(`${V}/frameworks`).set(a.admin.auth).set(a.org).expect(200)).body[0].used).toBe(B(1));
    expect((await t.db.query(`select active from limit_usages where source_id = $1`, [id])).rows[0].active).toBe(false);
  });
});

describe("a single guarantee and a crowdfunding contract", () => {
  it("gs: the text names the beneficiary, the kind and the end date; the deposit and fee paid are the contract's", async () => {
    const a = await company(941);
    await deposit(a, a.acct.iban, 2n * B1);
    const id = await toCommittee(a, "guarantee", B(1), (doc) => guaranteeWs(doc));
    expect((await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(1) })).body.error).toMatchObject({ code: "COMMITTEE_VALUES_MISSING" });
    await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(1), contract: { template: "gs", values: { "نرخ وجه التزام روزانه": "2" } } }).expect(200);
    const c = (await contracts(id)).contracts[0];
    const f = Object.fromEntries(c.fields.map((x: any) => [x.label, x]));
    expect(f["نام مضمون‌له"].value).toBe("شرکت پالایش نفت");
    expect(f["نوع ضمانت‌نامه"].value).toBe("حسن انجام تعهدات");
    expect(f["تاریخ سررسید ضمانت‌نامه"].missing).toBe(false);
    expect(f["کارمزد ضمانت‌نامه (عدد)"].missing).toBe(false);
    expect(await throughSigning(a, id)).toMatchObject({ status: "deposit" });
    const g = (await t.http.get(`${V}/service-requests/${id}/guarantee`).set(a.admin.auth).set(a.org).expect(200)).body;
    const terms = (await t.db.query(`select terms from contracts where request_id = $1`, [id])).rows[0].terms;
    expect({ deposit: g.deposit, fee: g.fee, due_on: g.due_on }).toEqual(terms);
    expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/guarantee/pay`)).body.status).toBe("paid");
    await sp(an, id, "guarantee/issue", { guarantee_no: "G-1405-0900" }).expect(200);
    expect(await status(id)).toBe("completed");
  });

  it("crowdfunding: the internal jo'ale on the application — numbers, draft, approval by another person, OTP signature, in person", async () => {
    const a = await company(942);
    const b = await company(943);
    const ini = "0190a1b2-0000-7000-8000-0000000009a1", app = "0190a1b2-0000-7000-8000-0000000009a2";
    await t.db.query(`insert into initiatives (id, applicant_org_id, title, description, sector, location, started_on, progress_summary, created_by) values ($1,$2,'طرح توکنی','شرح','فناوری','تهران','2026-01-01','پیشرفت',$3)`, [ini, a.orgId, a.admin.userId]);
    await t.db.query(`insert into applications (id, application_no, initiative_id, applicant_org_id, status, investment_type, requested_amount, proposed_rate, proposed_duration_days, proposed_rule, use_of_funds, repayment_source, created_by) values ($1,'AP-1405-90001',$2,$3,'due_diligence','project_finance',$4,'0.24',365,'all_or_nothing','x','y',$5)`, [app, ini, a.orgId, B(2), a.admin.userId]);
    const ap = (s: Session, what: string, body: object = {}) => t.http.post(`${V}/admin/applications/${app}/contract${what}`).set(s.auth).set(idem()).send(body);
    const o = (await t.http.get(`${V}/admin/applications/${app}/contract`).set(fm.auth).expect(200)).body;
    expect(o.contract).toBeNull();
    expect(o.default_template).toBe("ij");
    o.template = o.templates.find((x: any) => x.id === "ij");
    expect(o.templates.some((x: any) => x.id === "cj")).toBe(false); // the credit-line contracts are not for this
    const values = { ...Object.fromEntries(o.template.fields.map((x: string) => [x, /مبلغ/.test(x) ? B(2) : "4"])) };
    expect((await ap(fm, "", { values })).status).toBe(409); // not approved by the committee yet
    await t.db.query(`update applications set status = 'approved' where id = $1`, [app]);
    expect((await ap(an, "", { values })).status).toBe(403);
    // the manager's own table (doc 10 C26): every three months the profit, the principal with the last one — months only,
    // since the days count from the issue date
    expect(o.template.own_plan).toBe(true);
    values["مبلغ جعل (عدد)"] = B(3);
    const row = (month: number, amount: string) => ({ month, amount }), quarter = (BigInt(B(1)) / 4n).toString(), last = (BigInt(B(2)) + BigInt(quarter)).toString();
    const plan = [row(3, quarter), row(6, quarter), row(9, quarter), row(12, last)];
    expect((await ap(fm, "", { values, plan: plan.slice(0, 3) })).body.error.code).toBe("PLAN_INVALID");
    expect((await ap(fm, "", { values, plan: [{ due: "2030-01-01", amount: B(3) }] })).body.error.code).toBe("PLAN_INVALID");
    expect((await ap(fm, "", { template: "cj", values })).body.error.code).toBe("TEMPLATE_NOT_ALLOWED");
    const made = (await ap(fm, "", { template: "ij", values, plan }).expect(201)).body;
    expect((await ap(fm, "", { values })).body.error.code).toBe("CONTRACT_EXISTS");
    const c = (await t.http.get(`${V}/admin/applications/${app}/contract`).set(an.auth).expect(200)).body.contract;
    expect(c.fields.find((x: any) => x.label === "مبلغ قسط (عدد)").value.map((x: string) => x.replace(/[٬,]/g, "").replace(/[۰-۹]/g, (d: string) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))))).toEqual(plan.map((r) => r.amount));
    expect(JSON.stringify(c.text_changes)).toContain("روز انتشار واحدها"); // the approver sees the added condition
    const fill = Object.fromEntries(c.fields.filter((x: any) => x.missing && x.editable).map((x: any) => [x.label, "—"]));
    await t.http.put(`${V}/admin/contracts/${made.id}`).set(an.auth).send({ values: fill }).expect(200);
    await t.http.post(`${V}/admin/contracts/${made.id}/versions`).set(an.auth).set(idem()).send({}).expect(201);
    expect((await ap(an, "/submit").expect(200)).body.status).toBe("review");
    expect((await ap(an, "/decision", { decision: "approve" })).status).toBe(403);
    expect((await ap(cm, "/decision", { decision: "return" })).body.error.code).toBe("NOTE_REQUIRED");
    expect((await ap(cm, "/decision", { decision: "approve" }).expect(200)).body.status).toBe("published");
    expect((await otp(b.admin, b.org, "POST", `${V}/applications/${app}/contract/sign`)).status).toBe(404);
    expect((await otp(a.admin, a.org, "POST", `${V}/applications/${app}/contract/sign`)).body.status).toBe("signed");
    // the time is booked as for the other contracts
    const got = { received: [{ kind: "cheque", amount: B(2) }] }, days = await workdays(3), at = (d: string) => ({ date: d, from: "10:00", to: "11:00" });
    const slot = (s: typeof a, body: object) => t.http.post(`${V}/applications/${app}/contract/slot`).set(s.admin.auth).set(s.org).set(idem()).send(body);
    expect((await ap(an, "/in-person", got)).body.error.code).toBe("WRONG_STATE");
    expect((await slot(a, { index: 0 })).body.error.code).toBe("WRONG_STATE");
    expect((await ap(fin, "/slots", { slots: [at(days[0]), at(days[1])] })).status).toBe(403);
    expect((await ap(an, "/slots", { slots: [at(friday()), at(days[0])] })).body.error.code).toBe("SLOTS_INVALID");
    expect((await ap(an, "/slots", { slots: [at(days[0]), at(days[1])], place: "دفتر صندوق" }).expect(200)).body.slots.place).toBe("دفتر صندوق");
    expect((await ap(an, "/slots", { slots: [at(days[0]), at(days[1])] })).body.error.code).toBe("WRONG_STATE");
    expect((await ap(an, "/in-person", got)).body.error.code).toBe("WRONG_STATE"); // the company has not picked yet
    expect((await slot(b, { index: 0 })).status).toBe(404);
    expect((await slot(a, { index: 3 })).body.error.code).toBe("SLOT_INVALID");
    expect((await slot(a, { none: true, note: "هفته‌ی بعد" }).expect(200)).body.slots).toBeNull();
    await ap(an, "/slots", { slots: [at(days[1]), at(days[2])] }).expect(200);
    expect((await slot(a, { index: 1 }).expect(200)).body).toMatchObject({ status: "signed", slot_chosen: 1 });
    expect((await slot(a, { index: 0 })).body.error.code).toBe("WRONG_STATE");
    const asked = (await t.db.query(`select link, done_at from notifications where org_id = $1 and event_key = 'contract.slots'`, [a.orgId])).rows;
    expect(asked.length > 0 && asked.every((n: any) => n.link === `/applications/${app}` && n.done_at !== null)).toBe(true);
    expect((await ap(an, "/in-person", got).expect(200)).body.status).toBe("final");
    expect((await t.db.query(`select 1 from tasks where linked_id = $1 and workflow_key like 'contract.%' and status = 'open'`, [app])).rows).toHaveLength(0);
    const mine = (await t.http.get(`${V}/contracts`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(mine[0]).toMatchObject({ service: "crowdfunding", request_no: "AP-1405-90001", status: "final" });
    const link = (await t.db.query(`select link from notifications where org_id = $1 and event_key = 'contract.published'`, [a.orgId])).rows[0].link;
    expect(link).toBe(`/applications/${app}`);
  });
});

describe("support files both ways and notifications that ask for an action (doc 10 C12–C13)", () => {
  it("the fund attaches a file the company can open; another company's document cannot be attached", async () => {
    const a = await company(931);
    const b = await company(932);
    const mine = await uploadDoc(t, a.admin, a.orgId);
    const opened = (await t.http.post(`${V}/tickets`).set(a.admin.auth).set(a.org).send({ category: "other", subject: "پرسش درباره‌ی قرارداد", body: "نمونه‌ی قرارداد را می‌خواهیم.", attachment_doc_ids: [mine] }).expect(201)).body;
    const up = (await t.http.post(`${V}/admin/tickets/${opened.id}/upload-url`).set(an.auth).send({ filename: "نمونه قرارداد.pdf", mime: "application/pdf", size: 1200 }).expect(200)).body;
    t.storage.put(`orgs/${a.orgId}/${up.document_id}`, 1200);
    await t.http.post(`${V}/admin/tickets/${opened.id}/upload-complete`).set(an.auth).send({ document_id: up.document_id, sha256: "f".repeat(64) }).expect(200);
    const other = await uploadDoc(t, b.admin, b.orgId);
    expect((await t.http.post(`${V}/admin/tickets/${opened.id}/messages`).set(an.auth).send({ body: "پیوست", attachment_doc_ids: [other] })).body.error.code).toBe("BAD_ATTACHMENT");
    await t.http.post(`${V}/admin/tickets/${opened.id}/messages`).set(an.auth).send({ body: "نمونه پیوست شد.", attachment_doc_ids: [up.document_id] }).expect(200);
    const view = (await t.http.get(`${V}/tickets/${opened.id}`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(view.messages.map((m: any) => [m.side, m.attachment_doc_ids.length])).toEqual([["applicant", 1], ["fund", 1]]);
    expect((await t.http.get(`${V}/documents/${up.document_id}/download`).set(a.admin.auth).set(a.org).expect(200)).body.url).toBeTruthy();
    expect((await t.http.get(`${V}/documents/${up.document_id}/download`).set(b.admin.auth).set(b.org)).status).toBe(404);
    // the notification centre lists the action and whether it is done
    const n = (await t.http.get(`${V}/notifications`).set(a.admin.auth).expect(200)).body;
    expect(n.items[0]).toHaveProperty("action_key");
    expect(n.items[0]).toHaveProperty("done_at");
  });
  it("an addendum extends a multiple-use contract; with new instalments the guarantors must agree when the text does not say so", async () => {
    const f = (await t.db.query(`select f.*, c.org_id as org from frameworks f join contracts c on c.id = f.contract_id where f.status = 'active' and c.status = 'final' limit 1`)).rows[0];
    const AC = `${V}/admin/contracts/${f.contract_id}/addenda`, to = plus(String(f.valid_to instanceof Date ? f.valid_to.toISOString() : f.valid_to).slice(0, 10), 200);
    const body = (over: object) => ({ title: "تمدید قرارداد دفعات", reason: "ادامه‌ی همکاری", clauses: [], in_person: true, guarantors_ok: false, ...over });
    const create = (over: object) => t.http.post(AC).set(an.auth).set(idem()).send(body(over));
    expect((await create({ valid_to: plus(to, -300) })).body.error.code).toBe("DATE_INVALID");
    const made = (await create({ valid_to: to }).expect(201)).body.addenda[0];
    await t.http.post(`${V}/admin/addenda/${made.id}/submit`).set(an.auth).set(idem()).send({}).expect(200);
    expect((await otp(fm, null, "POST", `${V}/admin/addenda/${made.id}/decision`, { revision: 1, decision: "approve" })).status).toBe(200);
    // the company's signature is recorded here directly; the signing in person is what brings it into force
    const u = (await t.db.query(`select user_id from org_members where org_id = $1 limit 1`, [f.org])).rows[0].user_id;
    await t.db.query(`update contract_addenda set status = 'in_person', signed_by = $2, signed_at = now() where id = $1`, [made.id, u]);
    await t.http.post(`${V}/admin/addenda/${made.id}/in-person`).set(an.auth).set(idem()).send({ on: tehran() }).expect(200);
    expect((await t.http.get(AC).set(an.auth).expect(200)).body.framework.valid_to).toBe(to);
    const l = (await t.db.query(`select contract_id from facility_loans l join contracts c on c.id = l.contract_id where l.status = 'active' and c.template = 'ii' limit 1`)).rows[0];
    if (l) {
      const c = (await t.http.get(`${V}/admin/contracts/${l.contract_id}/addenda`).set(an.auth).expect(200)).body;
      if (!c.loan.blocked) expect((await t.http.post(`${V}/admin/contracts/${l.contract_id}/addenda`).set(an.auth).set(idem()).send(body({ items: [{ due: plus(tehran(), 300), amount: c.loan.remaining }] }))).body.error.code).toBe("GUARANTOR_CONSENT");
    }
  });
});

describe("ending a request before the payment (doc 10 C27)", () => {
  const gs = { decision: "approve", approved_amount: B(1), contract: { template: "gs", values: { "نرخ وجه التزام روزانه": "2" } } };
  const used = async (a: any) => (await t.db.query(`select count(*)::int as n from limit_usages where org_id = $1 and active`, [a.orgId])).rows[0].n;
  const tasks = async (id: string) => (await t.db.query(`select workflow_key as k, assignee_role as r from tasks where linked_id = $1 and status = 'open' order by 1`, [id])).rows;

  it("the company declines until it signs, with OTP; the limit is free again and the contract is cancelled", async () => {
    const a = await company(975), b = await company(976);
    const id = await toCommittee(a, "guarantee", B(1), (doc) => guaranteeWs(doc));
    const path = `${V}/service-requests/${id}/decline`, why = { reason: "کارفرما ضمانت‌نامه نمی‌خواهد" };
    expect((await otp(a.admin, a.org, "POST", path, why)).body.error.code).toBe("WRONG_STATE"); // the fund is still reviewing
    await sp(fm, id, "committee", { ...gs, meeting_on: tehran() }).expect(200);
    expect(await used(a)).toBe(1);
    expect((await otp(b.admin, b.org, "POST", path, why)).status).toBe(404);
    expect((await t.http.post(path).set(a.prep.auth).set(a.org).set(idem()).send(why)).status).toBe(403);
    expect((await otp(a.admin, a.org, "POST", path, why)).body.status).toBe("cancelled");
    expect(await used(a)).toBe(0);
    expect((await t.db.query(`select status from contracts where request_id = $1`, [id])).rows).toEqual([{ status: "cancelled" }]);
    expect(await tasks(id)).toEqual([]);
    expect((await signedLetter(t, a.admin, a.org, "guarantee", B(1))).status).toBe("worksheet"); // it can ask again
  });

  it("the fund proposes and another person approves; deposit, fee and collateral go back; the books balance", async () => {
    const a = await company(977);
    await deposit(a, a.acct.iban, 2n * B1);
    const id = await toCommittee(a, "guarantee", B(1), (doc) => guaranteeWs(doc));
    expect((await sp(an, id, "endings", { reason: "هنوز در کمیته است" })).body.error.code).toBe("WRONG_STATE");
    await sp(fm, id, "committee", { ...gs, meeting_on: tehran() }).expect(200);
    await throughSigning(a, id);
    const before = (await balances(a)).available;
    expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/guarantee/pay`)).body.status).toBe("paid");
    expect(BigInt((await balances(a)).available)).toBeLessThan(BigInt(before));
    expect((await otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/decline`, { reason: "پس از امضا" })).body.error.code).toBe("WRONG_STATE");
    const e = (await sp(an, id, "endings", { reason: "قرارداد پایه لغو شده است" }).expect(201)).body;
    expect((await sp(cm, id, "endings", { reason: "دوباره" })).body.error.code).toBe("ENDING_OPEN");
    expect(await tasks(id)).toContainEqual({ k: "request.end", r: "credit_manager" });
    const decide = (s: Session, body: object, eid = e.id) => t.http.post(`${V}/admin/request-endings/${eid}/decision`).set(s.auth).set(idem()).send(body);
    expect((await decide(an, { decision: "approve" })).status).toBe(403);
    expect((await decide(cm, { decision: "reject" })).body.error.code).toBe("NOTE_REQUIRED");
    await decide(cm, { decision: "reject", note: "با شرکت دوباره صحبت شود" }).expect(200);
    // the credit manager's own proposal goes to the fund manager
    const e2 = (await sp(cm, id, "endings", { reason: "قرارداد پایه لغو شده است" }).expect(201)).body;
    expect(await tasks(id)).toContainEqual({ k: "request.end", r: "fund_manager" });
    expect((await decide(cm, { decision: "approve" }, e2.id)).body.error.code).toBe("SELF_APPROVAL");
    expect((await decide(fm, { decision: "approve" }, e2.id).expect(200)).body.request_status).toBe("cancelled");
    expect((await balances(a)).available).toBe(before);
    expect(await used(a)).toBe(0);
    expect(await tasks(id)).toEqual([{ k: "collateral.return", r: "analyst" }]);
    const held = (await t.db.query(`select id from collateral_receipts where request_id = $1`, [id])).rows;
    for (const k of held) await t.http.post(`${V}/admin/collateral/${k.id}/return`).set(an.auth).set(idem()).send({}).expect(200);
    expect(await tasks(id)).toEqual([]);
    expect((await t.http.get(`${V}/admin/ledger/trial-balance`).set(fin.auth).expect(200)).body.balanced).toBe(true);
    const list = (await t.http.get(`${V}/admin/service-requests/${id}/endings`).set(an.auth).expect(200)).body;
    expect(list).toMatchObject({ can: false, items: [{ status: "approved" }, { status: "rejected" }] });
  });

  it("not once a payout is under way; it can be after the payout is cancelled", async () => {
    const a = await company(978);
    const id = await toCommittee(a, "internal", B(2), internalWs);
    const o = (await t.http.get(`${V}/admin/service-requests/${id}/contract-options`).set(fm.auth).expect(200)).body;
    const ij = o.templates.find((x: any) => x.id === "ij");
    const values = Object.fromEntries(ij.fields.map((f: string) => [f, /مبلغ/.test(f) ? B(2) : /نرخ/.test(f) ? "0.1" : "4"]));
    await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { template: "ij", values, collateral: [{ kind: "cheque", amount: B(1) }] } }).expect(200);
    expect((await throughSigning(a, id)).status).toBe("payout");
    const p = (await sp(fin, id, "payouts", { bank_account_id: a.acct.id, amount: B(2) }).expect(201)).body;
    expect((await sp(an, id, "endings", { reason: "انصراف شرکت" })).body.error.code).toBe("PAYOUT_OPEN");
    await t.http.post(`${V}/admin/service-payouts/${p.id}/cancel`).set(fin.auth).set(idem()).send({ reason: "پایان درخواست" }).expect(200);
    const e = (await sp(an, id, "endings", { reason: "انصراف شرکت" }).expect(201)).body;
    await t.http.post(`${V}/admin/request-endings/${e.id}/decision`).set(cm.auth).set(idem()).send({ decision: "approve" }).expect(200);
    expect(await status(id)).toBe("cancelled");
    expect((await t.db.query(`select status from contracts where request_id = $1`, [id])).rows).toEqual([{ status: "cancelled" }]);
  });
});

describe("one facility ceiling for everything lent (doc 10 C29)", () => {
  it("two requests that each fit cannot both be approved over it; what is stopped goes on when enough is freed", async () => {
    const a = await company(985);
    await t.db.query(`update credit_limits set ceilings = jsonb_set(ceilings, '{facility,cheque}', to_jsonb($2::text)) where org_id = $1`, [a.orgId, B(3)]);
    const first = await toCommittee(a, "internal", B(2), internalWs);
    // both are under review: nothing is in use yet, so the second fits as well
    const debt = (await signedLetter(t, a.admin, a.org, "debt", B(2), ["cheque"])).id as string;
    await sp(an, debt, "debt-scoring", { ceiling: B(2), max_months: 3, valid_to: plus(tehran(), 30) }).expect(200);
    await sp(fm, first, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: await contractInput(t, fm, first, B(2), {}, "ij") }).expect(200);
    const committee = (amount: string) => sp(fm, debt, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: amount, contract: { values: { "نرخ وجه التزام روزانه": "0.1" } } });
    expect((await committee(B(2))).body.error).toMatchObject({ code: "LIMIT_NO_LONGER_FITS", details: { project_ceiling: B(1) } });
    expect(await status(debt)).toBe("committee");
    await committee(B(1)).expect(200);
    // the ceiling is full: the next letter stops, and tells the company so
    const i = (await t.http.post(`${V}/service-inquiry`).set(a.admin.auth).set(a.org).set(idem()).send({ request_text: "احتراماً خواهشمند است اطلاعات شرکت در سامانه‌ی غزال بررسی و خدمات قابل دریافت تعیین شود.", interests: ["growth", "leasing"], ghazal_up_to_date: true, consent: true }).expect(201)).body;
    await t.http.post(`${V}/admin/service-inquiries/${i.id}/ghazal`).set(an.auth).set(idem()).send({ kb: "دانش‌بنیان", products: "حسگر", stage: "تولید و فروش" }).expect(200);
    await t.http.post(`${V}/admin/service-inquiries/${i.id}/decision`).set(an.auth).set(idem()).send({ decision: "open", opened: { growth: { on: true, max_rials: B(8) }, leasing: { on: false } }, message: "دو خدمت باز است." }).expect(200);
    const next = await signedLetter(t, a.admin, a.org, "growth", B(1));
    expect(next).toMatchObject({ status: "limit_short", limit_capacity: "0" });
    expect((await t.http.get(`${V}/case/limit`).set(a.admin.auth).set(a.org).expect(200)).body.limit.facility_used).toBe(B(3));
    // a guarantee has its own ceiling
    expect((await signedLetter(t, a.admin, a.org, "guarantee", B(1))).status).toBe("worksheet");
    const job = async () => (await t.http.post(`${V}/admin/jobs/case-housekeeping/run`).set(sa.auth).expect(200)).body.letters_reopened;
    await job();
    expect(await status(next.id)).toBe("limit_short");
    const usage = (await t.db.query(`select usage_id from service_requests where id = $1`, [first])).rows[0].usage_id;
    await t.http.post(`${V}/admin/limit-usages/${usage}/release`).set(fm.auth).send({ reason: "تسهیلات قبلی تسویه شد" }).expect(200);
    expect(await job()).toBe(1);
    expect(await status(next.id)).toBe("worksheet");
  });

  it("approves nothing over the guarantee ceiling either", async () => {
    const a = await company(986);
    const id = await toCommittee(a, "guarantee", B(1), (doc) => guaranteeWs(doc));
    await t.http.post(`${V}/admin/orgs/${a.orgId}/limit-usages`).set(an.auth).send({ source_type: "existing_guarantee", description: "ضمانت‌نامه‌ی پیشین", amount: B(100), ra: 0.9, re: 0.9 }).expect((r: any) => expect(r.status).toBeLessThan(300));
    expect((await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(1), contract: { template: "gs", values: { "نرخ وجه التزام روزانه": "2" } } })).body.error.code).toBe("LIMIT_NO_LONGER_FITS");
  });
});

describe("the limit follows the debt; a new facility may settle an old one (doc 10 C30–C31)", () => {
  it("repayment frees the ceiling, and a facility marked as settling does not count the old debt twice", async () => {
    const a = await company(987);
    t.cobank.limits.dailyRemaining = 100n * B1;
    await t.db.query(`update credit_limits set ra = 0.9, re = 0.9, ceilings = jsonb_set(ceilings, '{facility,cheque}', to_jsonb($2::text)) where org_id = $1`, [a.orgId, B(3)]); // the project's Ra × Re are the company's own
    const limit = async () => (await t.http.get(`${V}/case/limit`).set(a.admin.auth).set(a.org).expect(200)).body.limit;
    const lend = async (id: string, owed: bigint) => {
      const v = (await contractInput(t, fm, id, B(2), {}, "ij")).values;
      await sp(fm, id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: { template: "ij", values: { ...v, "مبلغ جعل (عدد)": owed.toString(), "تعداد": "2", "مبلغ پرداخت مرحله اول": B(2) }, collateral: [{ kind: "cheque", amount: B(2) }] } }).expect(200);
    };
    const pay = (id: string, body: object) => sp(fin, id, "payouts", body);
    const finish = async (pid: string) => { await otp(fmg, null, "POST", `${V}/admin/service-payouts/${pid}/approve`); await otp(fin, null, "POST", `${V}/admin/service-payouts/${pid}/send`); await settle(pid); };
    const repay = (id: string, amount: bigint) => otp(a.admin, a.org, "POST", `${V}/service-requests/${id}/repayments`, { amount: amount.toString() });

    // ---- the first facility: 2 billion lent, 2.2 to be paid back
    const old = await toCommittee(a, "internal", B(2), internalWs);
    const profit = B1 / 5n;
    await lend(old, 2n * B1 + profit);
    await throughSigning(a, old);
    expect((await limit()).facility_used).toBe(B(2));
    await finish((await pay(old, { bank_account_id: a.acct.id, amount: B(2) }).expect(201)).body.id);
    expect((await limit()).facility_used).toBe(B(2));
    await deposit(a, a.acct.iban, 3n * B1);
    const room = BigInt((await limit()).available);
    await repay(old, profit);
    expect((await limit()).facility_used).toBe(B(2)); // the profit is not credit
    await repay(old, B1 / 2n);
    expect((await limit()).facility_used).toBe((3n * B1 / 2n).toString());
    expect(BigInt((await limit()).available)).toBeGreaterThan(room); // the overall limit too
    const usage = (await t.db.query(`select amount_rials::text as a, active from limit_usages where source_id = $1`, [old])).rows[0];
    expect(usage).toEqual({ a: B(2), active: true }); // what was approved stays on record

    // ---- the second does not fit beside it: the expert is asked whether it settles the first
    const n = await signedLetter(t, a.admin, a.org, "internal", B(2));
    expect(n).toMatchObject({ status: "limit_short", limit_capacity: (3n * B1 / 2n).toString() });
    const asked = async () => (await t.db.query(`select status from tasks where linked_id = $1 and workflow_key = 'request.settles'`, [n.id])).rows.map((x: any) => x.status);
    expect(await asked()).toEqual(["open"]);
    const staff = async () => (await t.http.get(`${V}/admin/service-requests/${n.id}`).set(an.auth).expect(200)).body.settles;
    expect(await staff()).toMatchObject({ plan: null, options: [{ request_id: old, max: (3n * B1 / 2n).toString() }] });
    const mark = (request_id: string | null, amount?: string, s = an, id = n.id) => sp(s, id, "settles", { request_id, amount });
    expect((await mark(old, B(1), fin)).status).toBe(403);
    expect((await mark(old)).status).toBe(400);
    const b = await company(988);
    const other = await signedLetter(t, b.admin, b.org, "internal", B(1));
    expect((await mark(old, B(1), an, other.id)).status).toBe(404); // another company's debt
    // too little is settled: it still does not fit, and the reply says how much would
    expect((await mark(old, (B1 / 10n).toString()).expect(200)).body).toMatchObject({ status: "limit_short", fits: false, capacity: (16n * B1 / 10n).toString() });
    expect((await mark(old, B(1)).expect(200)).body).toMatchObject({ status: "worksheet", fits: true });
    expect(await asked()).toEqual(["done"]);
    expect((await t.http.get(`${V}/service-requests/${n.id}/worksheet`).set(a.admin.auth).set(a.org).expect(200)).body.settles).toEqual({ request_id: old, request_no: expect.any(String), amount: B(1) });
    // the same debt is not promised twice
    const third = await signedLetter(t, a.admin, a.org, "debt", B(1), ["cheque"]);
    expect((await mark(old, B(1), an, third.id)).body.error.code).toBe("WRONG_STATE"); // a debt purchase settles nothing

    await toCommittee(a, "internal", B(2), internalWs, n.id);
    await mark(null).then((r: any) => expect(r.status).toBe(200));
    expect((await sp(fm, n.id, "committee", { decision: "approve", meeting_on: tehran(), approved_amount: B(2), contract: await contractInput(t, fm, n.id, B(2), {}, "ij") })).body.error.code).toBe("LIMIT_NO_LONGER_FITS");
    await mark(old, B(1)).then((r: any) => expect(r.status).toBe(200));
    await lend(n.id, 2n * B1);
    expect((await mark(null)).body.error.code).toBe("WRONG_STATE"); // decided on that footing
    expect((await limit()).facility_used).toBe((5n * B1 / 2n).toString()); // 1.5 + 2 − 1, before the old debt is settled …
    await throughSigning(a, n.id);

    // ---- the promise comes before any money to the company
    expect((await t.http.get(`${V}/admin/service-requests/${n.id}/payouts`).set(fin.auth).expect(200)).body.plan).toMatchObject({ request_id: old, amount: B(1) });
    expect((await pay(n.id, { bank_account_id: a.acct.id, amount: B(2) })).body.error).toMatchObject({ code: "SETTLE_PLANNED", details: { amount: B(1) } });
    expect((await pay(n.id, { bank_account_id: a.acct.id, amount: B(2), settle: { request_id: old, amount: (B1 / 2n).toString() } })).body.error.code).toBe("SETTLE_PLANNED");
    await finish((await pay(n.id, { bank_account_id: a.acct.id, amount: B(2), settle: { request_id: old, amount: B(1) } }).expect(201)).body.id);
    expect((await limit()).facility_used).toBe((5n * B1 / 2n).toString()); // … and after it: 0.5 + 2
    // the rest of the old debt is paid: only the new one is left
    await repay(old, B1 / 2n);
    expect((await limit()).facility_used).toBe(B(2));
  });
});
