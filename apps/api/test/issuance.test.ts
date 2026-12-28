import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, addMember, stepUp, Session, uploadDoc, grantCreditLimit, verifiedAccount, finalContract } from "./helpers.js";
import { ChainService } from "../src/chain/chain.service.js";
import { IssuanceService } from "../src/offerings/issuance.service.js";

let t: TestApp;
let co: Session, an: Session, fin: Session, fin2: Session, fm: Session, tok: Session;
beforeAll(async () => {
  t = await makeApp();
  co = await staff(t, "09356660001", "compliance_officer");
  an = await staff(t, "09356660002", "analyst");
  fin = await staff(t, "09356660003", "finance_officer");
  fin2 = await staff(t, "09356660007", "finance_officer", "fund_manager");
  fm = await staff(t, "09356660004", "fund_manager");
  tok = await staff(t, "09356660005", "tokenisation_officer");
});
afterAll(async () => t.close());

const V = "/api/v1";
const B = 1_000_000_000n;
const today = () => new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10);
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
const chain = () => t.app.get(ChainService);
const iss = () => t.app.get(IssuanceService);
/** Runs the chain worker until nothing is waiting (each pass sends queued transactions and confirms sent ones). */
const outbox = async () => { for (let i = 0; i < 6; i++) await chain().processOutbox(50); };

/** A funded company: approved, a verified bank account, and `amount` deposited from it. */
async function funded(n: number, amount: bigint, opts: Parameters<typeof approvedOrg>[2] = {}) {
  const a = await approvedOrg(t, n, { compliance: co, ...opts });
  const acct = await verifiedAccount(t, a.admin, a.orgId, a.nationalId, `01700000000000000000${String(n).slice(-2)}`);
  if (amount > 0n) await deposit(a, acct.iban, amount);
  return { ...a, acct };
}
async function deposit(a: any, iban: string, amount: bigint) {
  const ins = await t.http.get(`${V}/deposit-instructions`).set(a.admin.auth).set(a.org).expect(200);
  t.cobank.deposit({ payId: ins.body.payment_id, amount, sourceIban: iban });
  await t.http.post(`${V}/admin/deposits/poll`).set(fin.auth).expect(200);
}
const bal = async (x: any) => (await t.http.get(`${V}/balances`).set(x.admin.auth).set(x.org).expect(200)).body;
async function signed(s: Session, org: any, method: string, path: string, body: unknown) {
  const su = await stepUp(t, s, method, path, body);
  return t.http.post(path).set(s.auth).set({ ...org, "x-step-up-token": su }).set(idem()).send(body as object);
}

/** Project company → crowdfunding application → limit check → committee → terms → published. */
async function published(n: number, amount: bigint, terms: Record<string, unknown> = {}) {
  const p = await funded(n, 0n, { crowdfunding: true });
  await grantCreditLimit(t, p.orgId, p.admin.userId);
  const prep = await addMember(t, p.admin, p.orgId, `0912555${String(n).padStart(4, "0")}`, "preparer");
  const ini = await t.http.post(`${V}/initiatives`).set(prep.auth).set(p.org).set(idem()).send({
    title: "خط تولید حسگر", description: "راه‌اندازی خط تولید حسگرهای صنعتی؛ فاز اول نصب تجهیزات انجام شده است.", sector: "فناوری صنعتی", location: "تهران",
    started_on: plus(today(), -90), progress_summary: "نصب ۴۰٪ تجهیزات انجام شده است.", evidence_doc_ids: [await uploadDoc(t, prep, p.orgId, "evidence")],
  }).expect(201);
  const app = (await t.http.post(`${V}/applications`).set(prep.auth).set(p.org).set(idem()).send({
    initiative_id: ini.body.id, investment_type: "project_finance", requested_amount: amount.toString(), min_amount: null, proposed_rate: "0.24", proposed_duration_days: 365,
    proposed_rule: "all_or_nothing", use_of_funds: "خرید تجهیزات.", repayment_source: "قرارداد فروش.", proposed_guarantees: [], document_ids: [],
  }).expect(201)).body;
  await t.http.post(`${V}/applications/${app.id}/request-approval`).set(prep.auth).set(p.org).expect(200);
  await signed(p.admin, p.org, "POST", `${V}/applications/${app.id}/submit`, {});
  await t.http.post(`${V}/admin/applications/${app.id}/start-screening`).set(an.auth).expect(200);
  await t.http.post(`${V}/admin/applications/${app.id}/screening`).set(an.auth).send({ checklist: [{ item: "کامل", ok: true }], outcome: "pass" }).expect(200);
  await t.http.post(`${V}/admin/applications/${app.id}/limit-check`).set(an.auth).send({ ra: 0.8, re: 0.7, reason: "ریسک فنی متوسط؛ بازار تضمین‌شده" }).expect(200);
  await t.http.post(`${V}/admin/applications/${app.id}/committee`).set(fm.auth).set(idem()).send({ decision: "approved", meeting_on: today(), note: "تصویب در کمیته" }).expect(200);
  const s = (await t.http.post(`${V}/admin/applications/${app.id}/series`).set(tok.auth).set(idem()).send({
    title: "حسگرهای صنعتی", summary: "تأمین مالی خرید تجهیزات خط تولید حسگرهای صنعتی؛ بازپرداخت از قرارداد فروش.",
    terms: { face_value_per_unit: "10000000", target_amount: amount.toString(), min_amount: null, under_subscription_rule: "all_or_nothing", investor_rate: "0.24", applicant_rate: "0.27",
      duration_days: 365, subscription_open_on: today(), subscription_close_on: plus(today(), 20), close_on_target: true, min_units_per_org: 1, max_units_per_org: null, fund_services: ["assessment", "collateral"], ...terms },
  }).expect(201)).body;
  await t.http.post(`${V}/admin/series/${s.id}/submit`).set(tok.auth).set(idem()).send({}).expect(200);
  await finalContract(t, s.id);
  await t.http.post(`${V}/admin/series/${s.id}/publish`).set(fm.auth).set(idem()).send({}).expect(200);
  return { p, s, appId: app.id as string };
}
async function buy(x: any, code: string, units: string) {
  const o = (await t.http.get(`${V}/opportunities/${code}`).set(x.admin.auth).set(x.org).expect(200)).body;
  const sub = (await t.http.post(`${V}/subscriptions`).set(x.admin.auth).set(x.org).set(idem()).send({ series_code: code, units, terms_hash: o.terms_hash, accept_terms: true, accept_risk: true, accept_fund_income: true }).expect(201)).body;
  const r = await signed(x.admin, x.org, "POST", `${V}/subscriptions/${sub.id}/approve`, {});
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}
const detail = async (id: string) => (await t.http.get(`${V}/admin/series/${id}`).set(fm.auth).expect(200)).body;
const reservedTotal = async (orgId: string) => (await t.db.query(`select coalesce(sum(b.balance),0)::text as s from ledger_accounts a join account_balances b on b.account_id = a.id where a.owner_id = $1 and a.kind = 'org_reserved'`, [orgId])).rows[0].s;

describe("issuance, disbursement, repayment and payouts (doc 09 S17–S20)", () => {
  it("full cycle: issue → tokens → disbursement → repayment → maturity → payout → burn → closed", async () => {
    const { p, s, appId } = await published(531, 10n * B);
    const i1 = await funded(532, 8n * B);
    const i2 = await funded(533, 3n * B);
    // investors' digital IDs are not on-chain yet: subscribing works, issuing waits
    await buy(i1, s.series_code, "750");
    await buy(i2, s.series_code, "250");
    expect((await detail(s.id)).status).toBe("subscription_closed");
    expect((await t.http.post(`${V}/admin/series/${s.id}/issue`).set(fm.auth).set(idem()).send({})).body.error.code).toBe("WALLETS_NOT_REGISTERED");
    await outbox();
    expect((await t.http.post(`${V}/admin/series/${s.id}/issue`).set(tok.auth).set(idem()).send({})).status).toBe(403);
    const issued = (await t.http.post(`${V}/admin/series/${s.id}/issue`).set(fm.auth).set(idem()).send({}).expect(200)).body;
    expect(issued).toMatchObject({ status: "issued", issued_units: "1000", issue_date: today(), maturity_date: plus(today(), 365) });
    expect(await reservedTotal(i1.orgId)).toBe("0");
    let d = await detail(s.id);
    expect(d.issuance.escrow_balance).toBe(String(10n * B));
    expect(d.subscriptions.every((x: any) => x.status === "allocated")).toBe(true);
    // the chain: token deployed, units minted → active, holdings follow the chain
    expect((await t.http.get(`${V}/portfolio`).set(i1.admin.auth).set(i1.org).expect(200)).body.minting).toEqual([{ series_code: s.series_code, units: "750" }]);
    await outbox();
    d = await detail(s.id);
    expect(d.status).toBe("active");
    expect(d.issuance.token_address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(d.issuance.holders.map((h: any) => h.units).sort()).toEqual(["250", "750"]);
    const hash = (await t.db.query(`select series_id_hash from series where id = $1`, [s.id])).rows[0].series_id_hash.toLowerCase();
    const token = t.chain.tokens.get(hash)!;
    expect(token.supply).toBe(1000n);
    const pf = (await t.http.get(`${V}/portfolio`).set(i1.admin.auth).set(i1.org).expect(200)).body;
    expect(pf.holdings[0]).toMatchObject({ series_code: s.series_code, units: "750", status: "active" });
    const perUnit = BigInt(d.issuance.investor_total_per_unit);
    expect(perUnit > 12_390_000n && perUnit < 12_410_000n).toBe(true); // 10 m + ≈ 24% for a year
    // isolation: an investor sees no obligations; the project company sees its own, never the holders
    expect((await t.http.get(`${V}/obligations`).set(i1.admin.auth).set(i1.org).expect(200)).body).toEqual([]);

    // disbursement: finance prepares, a fund manager (not the preparer) approves, finance sends, Jibit confirms
    const dsb = (await t.http.post(`${V}/admin/series/${s.id}/disbursements`).set(fin2.auth).set(idem()).send({ bank_account_id: p.acct.id }).expect(201)).body;
    expect(dsb.amount).toBe(String(10n * B));
    expect((await t.http.post(`${V}/admin/disbursements/${dsb.id}/approve`).set(fin2.auth).set(idem()).send({})).body.error.code).toBe("MAKER_CHECKER");
    expect((await t.http.post(`${V}/admin/disbursements/${dsb.id}/send`).set(fin.auth).set(idem()).send({})).body.error.code).toBe("WRONG_STATE");
    await t.http.post(`${V}/admin/disbursements/${dsb.id}/approve`).set(fm.auth).set(idem()).send({}).expect(200);
    expect((await t.http.post(`${V}/admin/disbursements/${dsb.id}/send`).set(fin.auth).set(idem()).send({}).expect(200)).body.status).toBe("sent");
    expect(t.cobank.settlements.get(dsb.id)!.req).toMatchObject({ destinationIban: p.acct.iban, amount: 10n * B });
    t.cobank.setSettlement(dsb.id, "TRANSFERRED");
    expect(await iss().pollDisbursements()).toMatchObject({ completed: 1 });
    d = await detail(s.id);
    expect(d.issuance.escrow_balance).toBe("0");
    expect(d.issuance.disbursements[0].status).toBe("completed");

    // repayment from the company's wallet; notices before maturity
    const ob = (await t.http.get(`${V}/obligations`).set(p.admin.auth).set(p.org).expect(200)).body[0];
    const due = BigInt(ob.due);
    expect(ob).toMatchObject({ series_code: s.series_code, repaid: "0", disbursement: { status: "completed" } });
    await deposit(p, p.acct.iban, due + B);
    const path = `${V}/obligations/${s.series_code}/repay`;
    expect((await signed(p.admin, p.org, "POST", path, { amount: (due + 1n).toString() })).body.error.code).toBe("AMOUNT_ABOVE_DUE");
    expect((await signed(p.admin, p.org, "POST", path, { amount: String(5n * B) })).body).toMatchObject({ repaid: String(5n * B), remaining: (due - 5n * B).toString() });
    expect((await signed(i1.admin, i1.org, "POST", path, { amount: "1000" })).status).toBe(404);
    await t.db.query(`update series set maturity_date = $2 where id = $1`, [s.id, plus(today(), 6)]);
    expect(await iss().maturityJob()).toMatchObject({ notices: 2, matured: 0 }); // T-30 and T-7
    expect(await iss().maturityJob()).toMatchObject({ notices: 0 });
    // a payout before maturity is refused; at maturity a shortfall blocks it
    expect((await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({})).body.error.code).toBe("NOT_MATURED");
    await t.db.query(`update series set maturity_date = $2 where id = $1`, [s.id, today()]);
    expect(await iss().maturityJob()).toMatchObject({ matured: 1 });
    expect((await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({})).body.error.code).toBe("PARTIAL_COLLECTION");
    await signed(p.admin, p.org, "POST", path, { amount: (due - 5n * B).toString() });

    // payout: finance prepares, the fund manager approves; spread to the fund, face + return to each holder
    const before1 = BigInt((await bal(i1)).available), before2 = BigInt((await bal(i2)).available);
    const run = (await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({}).expect(201)).body;
    expect(run).toMatchObject({ kind: "maturity", final: true, to_investors: (perUnit * 1000n).toString(), to_fund: (due - perUnit * 1000n).toString() });
    expect((await t.http.post(`${V}/admin/payout-runs/${run.id}/approve`).set(fin2.auth).set(idem()).send({})).status).toBe(200); // fin2 is a fund manager and did not prepare it
    expect(BigInt((await bal(i1)).available) - before1).toBe(perUnit * 750n);
    expect(BigInt((await bal(i2)).available) - before2).toBe(perUnit * 250n);
    expect((await t.db.query(`select active from limit_usages where source_type = 'application' and source_id = $1`, [appId])).rows[0].active).toBe(false);
    expect((await detail(s.id)).status).toBe("paid_out");
    await outbox();
    d = await detail(s.id);
    expect(d.status).toBe("closed");
    expect(d.issuance.holders).toEqual([]);
    expect(token.supply).toBe(0n);
    expect(d.issuance.repayment_balance).toBe("0");
    expect((await t.http.get(`${V}/portfolio`).set(i2.admin.auth).set(i2.org).expect(200)).body.payouts[0]).toMatchObject({ kind: "maturity", units: "250", amount: (perUnit * 250n).toString() });
    expect((await t.http.get(`${V}/admin/ledger/trial-balance`).set(fin.auth).expect(200)).body.balanced).toBe(true);
  });

  it("default: the fund manager declares it; recoveries are paid in runs by the waterfall; the last run burns the units", async () => {
    const { p, s } = await published(541, 2n * B);
    const i1 = await funded(542, 3n * B);
    await outbox();
    await buy(i1, s.series_code, "200");
    await t.http.post(`${V}/admin/series/${s.id}/issue`).set(fm.auth).set(idem()).send({}).expect(200);
    await outbox();
    let d = await detail(s.id);
    const due = BigInt(d.issuance.due), spread = BigInt(d.issuance.spread_per_unit) * 200n, per = BigInt(d.issuance.investor_total_per_unit);
    await deposit(p, p.acct.iban, 3n * B);
    const path = `${V}/obligations/${s.series_code}/repay`;
    await signed(p.admin, p.org, "POST", path, { amount: String(1n * B) });
    expect((await t.http.post(`${V}/admin/series/${s.id}/default`).set(fm.auth).set(idem()).send({ reason: "پرداخت نشد" })).body.error.code).toBe("WRONG_STATE"); // not matured yet
    await t.db.query(`update series set maturity_date = $2 where id = $1`, [s.id, today()]);
    await iss().maturityJob();
    await t.http.post(`${V}/admin/series/${s.id}/default`).set(fm.auth).set(idem()).send({ reason: "شرکت در سررسید بدهی را کامل نپرداخت" }).expect(200);
    // first recovery run: the investors first, whatever the rate policy says; the fund waits; tokens stay
    const r1 = (await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({}).expect(201)).body;
    expect(r1).toMatchObject({ kind: "default_distribution", final: false, to_fund: "0" });
    expect(BigInt(r1.to_investors)).toBe(1n * B);
    await t.http.post(`${V}/admin/payout-runs/${r1.id}/approve`).set(fm.auth).set(idem()).send({}).expect(200);
    await outbox();
    expect((await detail(s.id)).status).toBe("defaulted");
    // the guarantees are called; the company pays the rest; a final run completes and burns
    expect((await signed(p.admin, p.org, "POST", path, { amount: (due - 1n * B).toString() })).status).toBe(200);
    const r2 = (await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({ final: true }).expect(201)).body;
    expect(r2.to_fund).toBe(spread.toString());
    expect(BigInt(r1.to_investors) + BigInt(r2.to_investors)).toBe(per * 200n);
    await t.http.post(`${V}/admin/payout-runs/${r2.id}/approve`).set(fm.auth).set(idem()).send({}).expect(200);
    await outbox();
    d = await detail(s.id);
    expect(d.status).toBe("closed");
    expect(d.issuance.payout_runs.length).toBe(2);
    expect((await t.http.get(`${V}/admin/ledger/trial-balance`).set(fin.auth).expect(200)).body.balanced).toBe(true);
  });
});
