/** The fund's bank accounts and wallet (doc 10 C32–C33). */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approvedOrg, iban, idem, makeApp, makeFund, staff, stepUp, verifiedAccount, type Session, type TestApp } from "./helpers.js";

const V = "/api/v1", T = 10_000_000n; // one million toman in rials
let t: TestApp, co: Session, fin: Session, fin2: Session, fm: Session, fmg: Session, sa: Session, an: Session, fund: any, a: any;
let main = "", second = "", outside = "", companyIban = "";
const IB = { main: "", second: iban("0120000000000000000002"), outside: iban("0190000000000000000003"), shop: iban("0160000000000000000004") };

beforeAll(async () => {
  t = await makeApp({ collection: { iban: iban("0540000000000000000001"), bankName: "پارسیان", holderName: "صندوق", match: "pay_id" } });
  [co, fin, fin2, fm, fmg, sa, an] = [await staff(t, "09361110001", "compliance_officer"), await staff(t, "09361110002", "finance_officer"), await staff(t, "09361110003", "finance_officer", "finance_manager", "fund_manager"), await staff(t, "09361110004", "fund_manager"),
    await staff(t, "09361110005", "finance_manager"), await staff(t, "09361110006", "super_admin"), await staff(t, "09361110007", "analyst")];
  fund = await approvedOrg(t, 701, { compliance: co, name: "صندوق" });
  await makeFund(t, fund.orgId);
  a = await approvedOrg(t, 702, { compliance: co });
  companyIban = (await verifiedAccount(t, a.admin, a.orgId, a.nationalId, "0170000000000000000702")).iban;
  for (const i of [IB.second, IB.outside]) t.registry.ibans.set(i, { legalId: fund.nationalId, owners: ["صندوق"] });
  t.registry.ibans.set(IB.shop, { legalId: "10000000000", owners: ["فروشگاه نمونه"] });
});
afterAll(async () => t.close());

const get = async (s: Session, p: string, st = 200) => (await t.http.get(`${V}/admin/${p}`).set(s.auth).expect(st)).body;
const post = (s: Session, p: string, body: object = {}) => t.http.post(`${V}/admin/${p}`).set(s.auth).set(idem()).send(body);
const otp = async (s: Session, p: string, body: object = {}) => t.http.post(`${V}/admin/${p}`).set(s.auth).set({ "x-step-up-token": await stepUp(t, s, "POST", `${V}/admin/${p}`, body) }).set(idem()).send(body);
const acct = async (id: string) => (await get(fin, "fund-accounts")).find((x: any) => x.id === id);
const over = () => get(fin, "fund-wallet");
const poll = () => post(fin, "deposits/poll").expect(200);
const settle = async (id: string, state: any = "TRANSFERRED", why: string | null = null) => { t.cobank.setSettlement(id, state, why); await post(sa, "jobs/fund-transfers/run").expect(200); };
const code = (r: any) => r.body.error?.code;
const balanced = async () => { const b = await get(fin, "ledger/trial-balance"); expect(b.balanced).toBe(true); };
async function doc(s = fin) {
  const up = (await post(s, "fund-transfers/upload-url", { filename: "سند.pdf", mime: "application/pdf", size: 10 }).expect(200)).body;
  const key = (await t.db.query(`select storage_key from documents where id = $1`, [up.document_id])).rows[0].storage_key;
  t.storage.put(key, 10);
  await post(s, "fund-transfers/upload-complete", { document_id: up.document_id, sha256: createHash("sha256").update("x").digest("hex") }).expect(200);
  return up.document_id as string;
}
const uses = (o: object = {}) => ({ receives: false, pays: false, main_in: false, main_out: false, ...o });
async function addAccount(i: string, title: string, u: object) {
  const r = await post(fin, "fund-accounts", { iban: i, title, ...uses(u) });
  expect(r.status).toBe(201);
  expect((await otp(fm, `fund-accounts/${r.body.id}/decision`, { decision: "approve" })).status).toBe(200);
  return r.body.id as string;
}
const row = async (id: string) => [...(await get(fin, "fund-transfers?open=1")), ...(await get(fin, "fund-transfers?open=0"))].find((x: any) => x.id === id);

describe("bank accounts of the fund", () => {
  it("starts with the account of the server settings", async () => {
    const l = await get(fin, "fund-accounts");
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ iban: t.config.collection.iban, receives: true, pays: true, main_in: true, main_out: true, status: "active", books: "0", gap: null });
    main = l[0].id; IB.main = l[0].iban;
    await get(an, "fund-accounts", 403);
  });

  it("a new account is checked at the bank and approved by the fund manager, never by who added it", async () => {
    const body = { iban: IB.second, title: "حساب ملت", ...uses({ receives: true, pays: true }) };
    expect(code(await post(fin, "fund-accounts", { ...body, iban: "IR1" + "0".repeat(23) }))).toBe("IBAN_INVALID");
    expect(code(await post(fin, "fund-accounts", { ...body, iban: iban("0120000000000000000009") }))).toBe("IBAN_NOT_FOUND");
    expect(code(await post(fin, "fund-accounts", { ...body, iban: IB.main }))).toBe("IBAN_TAKEN");
    expect(code(await post(fin, "fund-accounts", { ...body, pays: false, main_out: true }))).toBe("MAIN_WITHOUT_USE");
    t.cobank.unconnected.add(IB.second);
    expect(code(await post(fin, "fund-accounts", body))).toBe("NOT_CONNECTED");
    t.cobank.unconnected.clear();
    expect((await post(fmg, "fund-accounts", body)).status).toBe(403);
    const r = await post(fin2, "fund-accounts", body);
    expect(r.body).toMatchObject({ status: "proposed", matched: true });
    expect(code(await otp(fin2, `fund-accounts/${r.body.id}/decision`, { decision: "approve" }))).toBe("SELF_APPROVAL");
    expect((await post(fm, `fund-accounts/${r.body.id}/decision`, { decision: "approve" })).status).toBe(403); // no code
    expect(code(await otp(fm, `fund-accounts/${r.body.id}/decision`, { decision: "reject" }))).toBe("NOTE_REQUIRED");
    expect((await otp(fm, `fund-accounts/${r.body.id}/decision`, { decision: "approve" })).body.status).toBe("active");
    second = r.body.id;
    outside = await addAccount(IB.outside, "حساب سرمایه", {});
    const ins = (await t.http.get(`${V}/deposit-instructions`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(ins.collection_iban).toBe(IB.main);
    expect(ins.other_accounts.map((x: any) => x.iban)).toEqual([IB.second]); // not the one outside the platform
  });

  it("a main account stays until another takes its place", async () => {
    expect(code(await post(fin, `fund-accounts/${main}/change`, { disable: true }))).toBe("MAIN_NEEDED");
    expect((await post(fin, `fund-accounts/${second}/change`, { title: "حساب ملت", ...uses({ receives: true, pays: true, main_in: true }) })).status).toBe(200);
    expect(code(await post(fin, `fund-accounts/${second}/change`, { disable: true }))).toBe("CHANGE_OPEN");
    expect((await acct(main)).main_in).toBe(true); // nothing changes before the approval
    expect((await otp(fm, `fund-accounts/${second}/decision`, { decision: "approve" })).status).toBe(200);
    expect([(await acct(main)).main_in, (await acct(second)).main_in, (await acct(main)).main_out]).toEqual([false, true, true]);
    await post(fin, `fund-accounts/${main}/change`, { title: "حساب اصلی صندوق", ...uses({ receives: true, pays: true, main_in: true, main_out: true }) }).expect(200);
    expect((await otp(fm, `fund-accounts/${main}/decision`, { decision: "approve" })).status).toBe(200);
  });
});

describe("money of several accounts", () => {
  it("reads every account, and keeps each one's money apart", async () => {
    const pay = (await t.http.get(`${V}/deposit-instructions`).set(a.admin.auth).set(a.org)).body.payment_id;
    t.cobank.deposit({ payId: pay, amount: 20n * T, sourceIban: companyIban, accountIban: IB.main });
    t.cobank.deposit({ payId: null, amount: 30n * T, sourceIban: companyIban, accountIban: IB.second }); // known by its account
    t.cobank.deposit({ payId: null, amount: 100n * T, sourceIban: IB.outside, accountIban: IB.main }); // the fund's own money
    await poll();
    expect([(await acct(main)).books, (await acct(second)).books]).toEqual([String(120n * T), String(30n * T)]);
    const o = await over();
    expect(o.fund.available).toBe(String(100n * T));
    expect(o.kept.companies).toBe(String(50n * T));
    expect(o.bank).toBe(String(150n * T));
    await balanced();
  });

  it("money nobody is known for waits, and can be given to the fund's wallet", async () => {
    t.cobank.deposit({ payId: null, amount: 5n * T, sourceIban: null, accountIban: IB.second });
    await poll();
    const l = (await get(co, "deposits/lines?status=suspense"))[0];
    expect(l.decision_reason).toBe("no_source_account");
    expect(code(await post(co, `deposits/lines/${l.id}/resolve`, { action: "internal", reason: "انتقال داخلی" }))).toBe("NO_INTERNAL_TRANSFER");
    await post(co, `deposits/lines/${l.id}/resolve`, { action: "fund", reason: "وصول چک به نفع صندوق" }).expect(200);
    expect((await over()).fund.available).toBe(String(105n * T));
    expect((await over()).kept.unknown).toBe("0");
  });

  it("compares the books with the bank", async () => {
    expect((await post(fin, `fund-accounts/${main}/balance`).expect(200)).body.answered).toBe(false);
    t.cobank.balances.set(IB.main, 120n * T); t.cobank.balances.set(IB.second, 34n * T);
    await post(sa, "jobs/fund-balances/run").expect(200);
    expect([(await acct(main)).gap, (await acct(second)).gap, (await acct(outside)).gap]).toEqual(["0", String(-1n * T), null]);
  });
});

describe("transfers from the fund's wallet", () => {
  it("pays someone else with a reason and a document; prepared, approved and sent by different people", async () => {
    const check = (await post(fin, "fund-payees/check", { iban: IB.shop }).expect(200)).body;
    expect(check).toMatchObject({ owners: ["فروشگاه نمونه"], own: null, company: null });
    const body = { kind: "out", pocket: "wallet", amount: String(10n * T), payee_iban: IB.shop, reason: "خرید تجهیزات اداری" };
    expect(code(await post(fin, "fund-transfers", body))).toBe("DOCUMENT_REQUIRED");
    const document_id = await doc();
    expect(code(await post(fin, "fund-transfers", { ...body, document_id, amount: String(106n * T) }))).toBe("INSUFFICIENT_BALANCE");
    expect(code(await post(fin, "fund-transfers", { ...body, document_id, payee_iban: IB.second }))).toBe("USE_INTERNAL");
    expect((await post(fmg, "fund-transfers", { ...body, document_id })).status).toBe(403);
    const r = await post(fin2, "fund-transfers", { ...body, document_id });
    expect(r.status).toBe(201);
    const id = r.body.id;
    expect(r.body).toMatchObject({ payee_name: "فروشگاه نمونه", status: "prepared", has_document: true });
    expect(code(await otp(fin2, `fund-transfers/${id}/approve`))).toBe("SELF_APPROVAL");
    expect(code(await otp(fin, `fund-transfers/${id}/send`))).toBe("WRONG_STATE");
    expect((await otp(fmg, `fund-transfers/${id}/approve`)).body.status).toBe("approved");
    expect((await over()).fund).toMatchObject({ available: String(95n * T), held: String(10n * T) });
    expect((await otp(fin, `fund-transfers/${id}/send`)).body).toMatchObject({ status: "sent", from_account_id: main });
    expect((await acct(main)).on_the_way).toBe(String(10n * T));
    await settle(id);
    expect((await row(id)).status).toBe("completed");
    expect((await over()).fund).toMatchObject({ available: String(95n * T), held: "0" });
    expect((await acct(main)).books).toBe(String(110n * T));
    expect((await get(fin, "fund-payees"))[0]).toMatchObject({ iban: IB.shop, name: "فروشگاه نمونه" });
    expect((await get(fm, `fund-transfers/${id}/file`)).url).toContain("memory://");
    await settle(id, "TRANSFERRED_REVERTED"); // the bank sends it back later
    expect((await row(id)).status).toBe("reverted");
    expect((await over()).fund.available).toBe(String(105n * T));
    await balanced();
  });

  it("a failed or cancelled transfer puts the money back; to the fund's own outside account no document is needed", async () => {
    const mk = async () => { const r = await post(fin, "fund-transfers", { kind: "out", pocket: "wallet", amount: String(7n * T), to_account_id: outside, reason: "انتقال به حساب سرمایه" }); expect(r.status).toBe(201); await otp(fm, `fund-transfers/${r.body.id}/approve`); return r.body.id as string; };
    const x = await mk();
    await post(fin, `fund-transfers/${x}/cancel`, { reason: "اشتباه بود" }).expect(200);
    const y = await mk();
    await otp(fin, `fund-transfers/${y}/send`);
    await settle(y, "FAILED", "BANK_DESTINATION_ACCOUNT_DORMANT");
    expect((await row(y)).status).toBe("failed");
    expect((await over()).fund).toMatchObject({ available: String(105n * T), held: "0" });
    // the answer was lost on the way, but Jibit has it: it is not sent twice
    const z = await mk();
    t.cobank.loseNextSettlementResponse = true;
    expect((await otp(fin, `fund-transfers/${z}/send`)).body).toMatchObject({ status: "sent", from_account_id: main });
    await settle(z);
    expect((await over()).fund.available).toBe(String(98n * T));
  });

  it("between two accounts: on the way until the other account shows it; the wallet does not change", async () => {
    const r = await post(fin, "fund-transfers", { kind: "internal", from_account_id: second, to_account_id: main, amount: String(25n * T), reason: "تجمیع موجودی" });
    expect(r.status).toBe(201);
    expect(code(await post(fin, "fund-transfers", { kind: "internal", from_account_id: second, to_account_id: second, amount: "10", reason: "تجمیع موجودی" }))).toBe("SAME_ACCOUNT");
    expect(code(await post(fin, "fund-transfers", { kind: "internal", from_account_id: second, to_account_id: main, amount: String(36n * T), reason: "تجمیع موجودی" }))).toBe("ACCOUNT_SHORT");
    await otp(fmg, `fund-transfers/${r.body.id}/approve`);
    await otp(fin, `fund-transfers/${r.body.id}/send`);
    await settle(r.body.id);
    expect(await over()).toMatchObject({ transit: String(25n * T), fund: { available: String(98n * T) } });
    t.cobank.deposit({ payId: null, amount: 25n * T, sourceIban: IB.second, accountIban: IB.main });
    t.cobank.deposit({ payId: null, amount: 25n * T, sourceIban: IB.second, accountIban: IB.main }); // one too many: nobody ordered it here
    await poll();
    const o = await over();
    expect([o.transit, o.fund.available, o.kept.unknown]).toEqual(["0", String(98n * T), String(25n * T)]);
    expect((await row(r.body.id)).arrived_at).toBeTruthy();
    const l = (await get(co, "deposits/lines?status=suspense"))[0];
    expect(l.decision_reason).toBe("fund_account_no_transfer");
    await post(co, `deposits/lines/${l.id}/resolve`, { action: "refund", reason: "واریز تکراری" }).expect(200);
    await balanced();
  });

  it("a payment leaves from the account that has the money", async () => {
    // main: 120 + 25 − 7 = 138 · second: 35 − 25 = 10
    const pay = (amount: bigint) => post(fin, "fund-transfers", { kind: "out", pocket: "wallet", amount: String(amount), to_account_id: outside, reason: "انتقال به حساب سرمایه" });
    const big = (await pay(98n * T)).body.id;
    await otp(fm, `fund-transfers/${big}/approve`); await otp(fin, `fund-transfers/${big}/send`);
    expect((await acct(main)).on_the_way).toBe(String(98n * T)); // not free any more, though the bank has not confirmed it
    await settle(big);
    expect((await acct(main)).books).toBe(String(40n * T));
  });

  it("income becomes money to spend, and what the bank does by itself is recorded with a document", async () => {
    await t.db.tx(async (q: any) => { // a paid invoice: 4 for the fund, 1 VAT
      const { LedgerService } = await import("../src/ledger/ledger.service.js"); const l = t.app.get(LedgerService);
      await l.post(q, { entryType: "invoice_payment", idempotencyKey: "t:inv", description: "صورت‌حساب", lines: [{ account: await l.account(q, "org_available", a.orgId), amount: 5n * T }, { account: await l.account(q, "fund_revenue_services"), amount: -4n * T }, { account: await l.account(q, "vat_payable"), amount: -1n * T }] });
    });
    const inc = (await post(fin, "fund-transfers", { kind: "to_wallet", amount: String(3n * T), reason: "کارمزدهای دی" }).expect(201)).body.id;
    expect((await otp(fmg, `fund-transfers/${inc}/approve`)).body.status).toBe("completed");
    expect((await over()).fund).toMatchObject({ available: String(3n * T), income: String(1n * T), vat: String(1n * T) });
    const today = new Date(Date.now() + 3.5 * 3600_000).toISOString().slice(0, 10), base = { account_id: main, happened_on: today, reason: "سود سپرده‌ی بانکی" };
    expect((await post(fin, "fund-transfers", { ...base, kind: "record_in", amount: String(2n * T) })).status).toBe(400); // no document
    expect(code(await post(fin, "fund-transfers", { ...base, kind: "record_in", amount: "10", happened_on: "2099-01-01", document_id: await doc() }))).toBe("DATE_IN_FUTURE");
    const i = (await post(fin, "fund-transfers", { ...base, kind: "record_in", amount: String(2n * T), document_id: await doc() }).expect(201)).body.id;
    const o = (await post(fin, "fund-transfers", { ...base, kind: "record_out", amount: String(1n * T), reason: "کارمزد بانک", document_id: await doc() }).expect(201)).body.id;
    for (const id of [i, o]) expect((await otp(fmg, `fund-transfers/${id}/approve`)).body.status).toBe("completed");
    expect((await over()).fund.available).toBe(String(4n * T));
    expect((await acct(main)).books).toBe(String(41n * T));
    await balanced();
  });

  it("shows every movement with the balance after it, and finds them", async () => {
    const w = await get(fin, "fund-wallet/entries?of=wallet");
    expect(w.items[0].balance).toBe(String(4n * T));
    expect(w.items[w.items.length - 1].balance).toBe(w.items[w.items.length - 1].amount);
    expect(BigInt(w.total_in) - BigInt(w.total_out)).toBe(4n * T);
    const page = await get(fin, "fund-wallet/entries?of=wallet&limit=2"), rest = await get(fin, `fund-wallet/entries?of=wallet&limit=2&before=${page.next}`);
    expect([...page.items, ...rest.items].map((x: any) => x.id)).toEqual(w.items.slice(0, 4).map((x: any) => x.id));
    const bank = await get(fm, `fund-wallet/entries?of=${main}`);
    expect(bank.items[0].balance).toBe((await acct(main)).books);
    expect((await get(fin, `fund-wallet/entries?of=wallet&q=${encodeURIComponent("کارمزد بانک")}`)).count).toBe(1);
    expect((await get(fin, "fund-wallet/entries?of=wallet&from=2099-01-01")).count).toBe(0);
    expect((await get(fin, "fund-wallet/entries?of=wallet&type=fund_to_wallet")).items[0].amount).toBe(String(3n * T));
    await get(an, "fund-wallet/entries?of=wallet", 403);
  });

  it("an account with money in it is not closed", async () => {
    expect(code(await post(fin, `fund-accounts/${second}/change`, { disable: true }))).toBe("ACCOUNT_NOT_EMPTY");
    await post(fin, `fund-accounts/${outside}/change`, { disable: true }).expect(200);
    expect((await otp(fm, `fund-accounts/${outside}/decision`, { decision: "approve" })).body.status).toBe("disabled");
  });
});
