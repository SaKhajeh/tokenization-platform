import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeApp, TestApp, idem, staff, approvedOrg, addMember, stepUp, Session, uploadDoc, grantCreditLimit, verifiedAccount, finalContract, makeFund } from "./helpers.js";
import { ChainService } from "../src/chain/chain.service.js";
import { RepaymentsService } from "../src/contracts/repayments.service.js";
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
async function published(n: number, amount: bigint, terms: Record<string, unknown> = {}, contract: Parameters<typeof finalContract>[2] = {}) {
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
    terms: { face_value_per_unit: "10000000", target_amount: amount.toString(), min_amount: null, under_subscription_rule: "all_or_nothing", investor_rate: "0.24",
      duration_days: 365, subscription_open_on: today(), subscription_close_on: plus(today(), 20), close_on_target: true, min_units_per_org: 1, max_units_per_org: null, ...terms },
  }).expect(201)).body;
  await t.http.post(`${V}/admin/series/${s.id}/submit`).set(tok.auth).set(idem()).send({}).expect(200);
  await finalContract(t, s.id, contract);
  await t.http.post(`${V}/admin/series/${s.id}/publish`).set(fm.auth).set(idem()).send({}).expect(200);
  return { p, s, appId: app.id as string };
}
async function buy(x: any, code: string, units: string) {
  const o = (await t.http.get(`${V}/opportunities/${code}`).set(x.admin.auth).set(x.org).expect(200)).body;
  const sub = (await t.http.post(`${V}/subscriptions`).set(x.admin.auth).set(x.org).set(idem()).send({ series_code: code, units, terms_hash: o.terms_hash, accept_terms: true, accept_risk: true }).expect(201)).body;
  const r = await signed(x.admin, x.org, "POST", `${V}/subscriptions/${sub.id}/approve`, {});
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}
const detail = async (id: string) => (await t.http.get(`${V}/admin/series/${id}`).set(fm.auth).expect(200)).body;
const reservedTotal = async (orgId: string) => (await t.db.query(`select coalesce(sum(b.balance),0)::text as s from ledger_accounts a join account_balances b on b.account_id = a.id where a.owner_id = $1 and a.kind = 'org_reserved'`, [orgId])).rows[0].s;

const loan = async (p: any, appId: string) => (await t.http.get(`${V}/service-requests/${appId}/repayments`).set(p.admin.auth).set(p.org)).body;
const debts = async () => (await t.http.get(`${V}/admin/investor-debts`).set(fin.auth).expect(200)).body;
const daily = () => t.app.get(RepaymentsService).daily();
async function disburse(s: any, p: any) {
  const d = (await t.http.post(`${V}/admin/series/${s.id}/disbursements`).set(fin.auth).set(idem()).send({ bank_account_id: p.acct.id }).expect(201)).body;
  await t.http.post(`${V}/admin/disbursements/${d.id}/approve`).set(fm.auth).set(idem()).send({}).expect(200);
  await t.http.post(`${V}/admin/disbursements/${d.id}/send`).set(fin.auth).set(idem()).send({}).expect(200);
  t.cobank.setSettlement(d.id, "TRANSFERRED");
  await iss().pollDisbursements();
}
/** Moves an open debt and its series back in time by `days`, as if they had started earlier. */
async function age(s: any, appId: string, days: number) {
  await t.db.query(`update facility_loans set rows = (select jsonb_agg(jsonb_build_object('due', to_char((r->>'due')::date - $2::int, 'YYYY-MM-DD'), 'amount', r->>'amount') order by r->>'due') from jsonb_array_elements(rows) r) where request_id = $1`, [appId, days]);
  await t.db.query(`update series set maturity_date = maturity_date - $2::int where id = $1`, [s.id, days]);
}
let fund: any;

describe("issuance, disbursement, repayment and payouts (doc 09 S17–S20)", () => {
  it("full cycle: issue → tokens → disbursement → the company's instalments → maturity → the fund pays the investors → burn → closed", async () => {
    fund = await funded(539, 0n);
    await makeFund(t, fund.orgId);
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
    expect((await loan(p, appId)).error.code).toBe("NOT_FOUND"); // the company owes nothing before the money reaches it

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

    // the company's debt to the fund starts, by its own contract; an investor cannot see it
    const due = (10n * B * 127n) / 100n;
    let l = await loan(p, appId);
    expect(l).toMatchObject({ status: "active", total: due.toString(), repaid: "0" });
    expect(l.rows.length).toBe(4);
    expect((await loan(i1, appId)).error.code).toBe("NOT_FOUND");
    expect((await t.http.get(`${V}/repayments`).set(i1.admin.auth).set(i1.org).expect(200)).body).toEqual([]);
    expect((await t.http.get(`${V}/repayments`).set(p.admin.auth).set(p.org).expect(200)).body[0]).toMatchObject({ request_id: appId, service: "crowdfunding" });
    expect((await t.http.get(`${V}/admin/repayments?status=active`).set(fin.auth).expect(200)).body.some((x: any) => x.request_id === appId)).toBe(true);
    // everyone who works on repayments can open the page they are on
    for (const [i, role] of (["finance_officer", "finance_manager", "credit_manager"] as const).entries()) {
      const w = await staff(t, `0935666001${i}`, role);
      for (const u of [`admin/applications/${appId}`, `admin/service-requests/${appId}/repayments`]) expect((await t.http.get(`${V}/${u}`).set(w.auth)).status, `${role} ${u}`).toBe(200);
    }
    // it pays from its wallet; the money is the fund's at once
    await deposit(p, p.acct.iban, due + B);
    const path = `${V}/service-requests/${appId}/repayments`;
    expect((await signed(p.admin, p.org, "POST", path, { amount: String(5n * B) })).status).toBe(200);
    expect((await bal(fund)).available).toBe(String(5n * B));
    expect((await signed(i1.admin, i1.org, "POST", path, { amount: "1000" })).status).toBe(404);
    // what must stay in the fund's wallet: what the investors are owed beyond what is still to come
    const owed = perUnit * 1000n;
    let c = await debts();
    expect(c).toMatchObject({ wallet: String(5n * B), owed: owed.toString(), expected: (due - 5n * B).toString(), keep: (owed - (due - 5n * B)).toString(), short: "0" });
    expect((await t.http.get(`${V}/admin/investor-debts`).set(tok.auth)).status).toBe(200); // may read the offerings
    // a payout before maturity is refused; at maturity it does not wait for the company, only for the fund's own balance
    expect((await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({})).body.error.code).toBe("NOT_MATURED");
    await t.db.query(`update series set maturity_date = $2 where id = $1`, [s.id, plus(today(), 6)]);
    expect(await iss().maturityJob()).toMatchObject({ notices: 1, matured: 0 }); // the wallet would not cover it: finance is told
    expect(await iss().maturityJob()).toMatchObject({ notices: 0 });
    await t.db.query(`update series set maturity_date = $2 where id = $1`, [s.id, today()]);
    expect(await iss().maturityJob()).toMatchObject({ matured: 1 });
    const early = (await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({}).expect(201)).body;
    const refused = (await t.http.post(`${V}/admin/payout-runs/${early.id}/approve`).set(fm.auth).set(idem()).send({})).body.error;
    expect(refused).toMatchObject({ code: "FUND_BALANCE", details: { missing: (owed - 5n * B).toString() } });
    await t.http.post(`${V}/admin/payout-runs/${early.id}/cancel`).set(fin.auth).set(idem()).send({}).expect(200);
    await signed(p.admin, p.org, "POST", path, { amount: (due - 5n * B).toString() });
    l = await loan(p, appId);
    expect(l.status).toBe("settled");
    expect((await t.db.query(`select active from limit_usages where source_type = 'application' and source_id = $1`, [appId])).rows[0].active).toBe(false);

    // payout: finance prepares, the fund manager approves; each holder gets face + return, the fund keeps the rest
    const before1 = BigInt((await bal(i1)).available), before2 = BigInt((await bal(i2)).available);
    const run = (await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({}).expect(201)).body;
    expect(run).toMatchObject({ kind: "maturity", to_investors: owed.toString() });
    expect((await t.http.post(`${V}/admin/payout-runs/${run.id}/approve`).set(fin2.auth).set(idem()).send({})).status).toBe(200); // fin2 is a fund manager and did not prepare it
    expect(BigInt((await bal(i1)).available) - before1).toBe(perUnit * 750n);
    expect(BigInt((await bal(i2)).available) - before2).toBe(perUnit * 250n);
    expect((await bal(fund)).available).toBe((due - owed).toString()); // the fund's income
    expect((await detail(s.id)).status).toBe("paid_out");
    await outbox();
    d = await detail(s.id);
    expect(d.status).toBe("closed");
    expect(d.issuance.holders).toEqual([]);
    expect(token.supply).toBe(0n);
    c = await debts();
    expect(c).toMatchObject({ owed: "0", keep: "0", items: [] });
    expect((await t.http.get(`${V}/portfolio`).set(i2.admin.auth).set(i2.org).expect(200)).body.payouts[0]).toMatchObject({ kind: "maturity", units: "250", amount: (perUnit * 250n).toString() });
    expect((await t.http.get(`${V}/admin/ledger/trial-balance`).set(fin.auth).expect(200)).body.balanced).toBe(true);
  });

  it("10 → 17 by the company in four payments, 14.5 to the investors: the fund uses the early money, and pays on the day although the company is late", async () => {
    const plan = [3, 6, 9, 12].map((month, i) => ({ month, amount: (i === 3 ? 11_750n * (B / 1000n) : 1_750n * (B / 1000n)).toString() }));
    const { p, s, appId } = await published(541, 10n * B, { investor_rate: "0.45" }, { debt: 17n * B, plan });
    const before = BigInt((await bal(fund)).available);
    const i1 = await funded(542, 11n * B);
    await outbox();
    await buy(i1, s.series_code, "1000");
    await t.http.post(`${V}/admin/series/${s.id}/issue`).set(fm.auth).set(idem()).send({}).expect(200);
    await outbox();
    await disburse(s, p);
    const owed = BigInt((await detail(s.id)).issuance.owed);
    expect(owed > 14_480n * (B / 1000n) && owed < 14_520n * (B / 1000n)).toBe(true);
    let l = await loan(p, appId);
    expect(l.rows.map((r: any) => r.amount)).toEqual(plan.map((r) => r.amount));
    expect(l.rows[3].due <= plus(today(), 365)).toBe(true); // not after the investors' day
    // three quarters are paid on time
    await deposit(p, p.acct.iban, 6n * B);
    const path = `${V}/service-requests/${appId}/repayments`, quarter = 1_750n * (B / 1000n);
    for (let i = 0; i < 3; i++) expect((await signed(p.admin, p.org, "POST", path, { amount: quarter.toString() })).status).toBe(200);
    expect(BigInt((await bal(fund)).available) - before).toBe(3n * quarter);
    const c = await debts(), last = 11_750n * (B / 1000n);
    expect(c).toMatchObject({ keep: (owed - last).toString(), free: (before + 3n * quarter - (owed - last)).toString(), short: "0" });
    // the last day passes and the company has not paid: its instalment is overdue with a penalty, the investors still get all of it
    await age(s, appId, 370);
    await daily();
    l = await loan(p, appId);
    expect(l.overdue).toBe(last.toString());
    expect(BigInt(l.penalty) > 0n).toBe(true);
    expect((await debts()).keep).toBe(owed.toString()); // overdue money is not counted on
    expect(await iss().maturityJob()).toMatchObject({ matured: 1 });
    await deposit(fund, fund.acct.iban, 10n * B); // the fund brings its own money
    const run = (await t.http.post(`${V}/admin/series/${s.id}/payout-runs`).set(fin.auth).set(idem()).send({}).expect(201)).body;
    const had = BigInt((await bal(i1)).available);
    await t.http.post(`${V}/admin/payout-runs/${run.id}/approve`).set(fm.auth).set(idem()).send({}).expect(200);
    expect(BigInt((await bal(i1)).available) - had).toBe(owed);
    await outbox();
    expect((await detail(s.id)).status).toBe("closed");
    // the company still owes the fund, and the fund keeps the penalty
    l = await loan(p, appId);
    expect(l.status).toBe("active");
    await deposit(p, p.acct.iban, 20n * B);
    const wallet = BigInt((await bal(fund)).available);
    expect((await signed(p.admin, p.org, "POST", path, { amount: l.outstanding })).status).toBe(200);
    expect(BigInt((await bal(fund)).available) - wallet).toBe(last + BigInt(l.penalty));
    expect((await loan(p, appId)).status).toBe("settled");
    expect((await t.http.get(`${V}/admin/ledger/trial-balance`).set(fin.auth).expect(200)).body.balanced).toBe(true);
  });
});
