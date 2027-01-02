import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { makeApp, TestApp, staff, approvedOrg, verifiedAccount, iban, Session } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { JibitError, JibitHttp, jibitProducts } from "../src/integrations/jibit.js";
import { JibitCobank, NO_LIMIT } from "../src/integrations/cobank.js";
import { JibitRegistry } from "../src/integrations/registry.js";
import { JibitSms } from "../src/integrations/providers.js";

/** Our adapters against the shapes in Jibit's document (2026-12). `fetch` is replaced: no test ever reaches Jibit. */
const IB = "IR120540000000000000000001";
const products = jibitProducts({ baseUrl: "https://jibit.test", smsApiKey: "k", smsSecret: "s", smsSender: "1000", smsOtpTemplate: "otp", ideApiKey: "k", ideSecret: "s", cobankApiKey: "k", cobankSecret: "s" });
type Answer = [number, unknown] | Error;
function jibit(answer: (method: string, path: string, body: any) => Answer) {
  const calls: { method: string; path: string; body: any }[] = [];
  vi.stubGlobal("fetch", async (url: any, init: any) => {
    const path = String(url).replace("https://jibit.test", ""), body = init?.body ? JSON.parse(init.body) : undefined;
    if (/tokens\/generate|auth\/authenticate/.test(path)) return new Response(JSON.stringify({ accessToken: "t", access_token: "t", refreshToken: "r" }), { status: 200 });
    calls.push({ method: init.method, path, body });
    const a = answer(init.method, path, body);
    if (a instanceof Error) throw a;
    return new Response(typeof a[1] === "string" ? a[1] : JSON.stringify(a[1]), { status: a[0] });
  });
  return { calls, http: new JibitHttp("https://jibit.test") };
}
afterEach(() => vi.unstubAllGlobals());

describe("Jibit: accounts and transfers", () => {
  it("reads one limit, separate limits, and no limit at all", async () => {
    let r: any = { dailyLimitation: { remainingAmount: 500 }, monthlyLimitation: { remainingAmount: 900 } };
    const j = jibit(() => [200, r]), c = new JibitCobank(j.http, products.cobank, "pay_id");
    expect(await c.transferLimits(IB, "ACH")).toEqual({ dailyRemaining: 500n, monthlyRemaining: 900n });
    r = { dailyLimitation: null, dailyInternalLimitation: { remainingAmount: 70 }, dailyExternalLimitation: { remainingAmount: 30 } };
    expect(await c.transferLimits(IB, "NORMAL")).toEqual({ dailyRemaining: 70n, monthlyRemaining: NO_LIMIT });
    expect((await c.transferLimits(IB, "RTGS")).dailyRemaining).toBe(30n);
    r = { dailyLimitation: { remainingAmount: 0 } }; // used up is not the same as absent
    expect((await c.transferLimits(IB, "ACH")).dailyRemaining).toBe(0n);
    r = { dailyLimitation: { limit: 5 } };
    await expect(c.transferLimits(IB, "ACH")).rejects.toBeInstanceOf(JibitError);
  });

  it("only an empty list means a transfer was never sent", async () => {
    let a: Answer = [200, []];
    const j = jibit(() => a), c = new JibitCobank(j.http, products.cobank, "pay_id");
    expect(await c.settlementStatus("id-1")).toBeNull();
    expect(j.calls[0]).toMatchObject({ method: "POST", path: "/cobank/v1/orders/settlement/batch-inquiry?showArchive=true", body: { trackIds: ["id-1"] } });
    a = [200, [{ trackId: "id-1", records: [{ state: "TRANSFERRED", bankReferenceNumber: "B1" }] }]];
    expect(await c.settlementStatus("id-1")).toMatchObject({ trackId: "id-1", state: "TRANSFERRED", bankReferenceNumber: "B1" });
    for (const bad of [[404, { code: "x" }], [503, "<html>"], [200, [{ trackId: "a" }, { trackId: "b" }]], new TypeError("fetch failed")] as Answer[]) {
      a = bad;
      await expect(c.settlementStatus("id-1")).rejects.toBeInstanceOf(JibitError);
    }
  });

  it("deposits: the list with payment IDs, or the ordinary one", async () => {
    const j = jibit((_m, p) => [200, p.includes("waitingForVerify") ? { elements: [], hasNext: false } : {}]);
    for (const [match, dir] of [["pay_id", "variz-pid"], ["source_account", "variz"]] as const) {
      const c = new JibitCobank(j.http, products.cobank, match), base = `/cobank/v1/orders/aug-statement/${IB}/${dir}`;
      j.calls.length = 0;
      await c.waitingForVerify(IB, 0, 50); await c.verify(IB, "R"); await c.toBeDecided(IB, "R"); await c.fullRefund(IB, "R");
      expect(j.calls.map((x) => `${x.method} ${x.path}`)).toEqual([`GET ${base}/waitingForVerify?pageNumber=0&pageSize=50`, `GET ${base}/R/verify`, `GET ${base}/R/to-be-decided`, `POST ${base}/R/full-refund`]);
    }
  });
});

describe("Jibit: several accounts of the fund (doc 10 C32)", () => {
  it("which accounts Jibit serves, the balance at the bank, and each account's own list of deposits", async () => {
    let state = "SUCCESSFUL";
    const j = jibit((_m, p) => [200, p === "/cobank/v1/accounts/" ? [{ iban: IB, active: true }, { iban: "IR2", active: false }] : p.includes("submit-balance-order") ? { state, totalBalance: 1200, remainingBalance: 1000 } : { elements: [], hasNext: false }]);
    const c = new JibitCobank(j.http, products.cobank, "pay_id");
    expect([await c.connected(IB), await c.connected("IR2"), await c.connected("IR3")]).toEqual([true, false, false]);
    expect(await c.balance(IB)).toBe(1200n);
    state = "PROCESSING";
    expect(await c.balance(IB)).toBeNull(); // the last known balance stays
    await c.waitingForVerify(IB, 0, 50, "source_account");
    expect(j.calls.at(-1)!.path).toContain("/variz/waitingForVerify");
  });
});

describe("Jibit: inquiries and SMS", () => {
  it("a company without announced signatories is still found", async () => {
    const j = jibit((_m, p) => (p.includes("signHolders") ? [404, { code: "legal_sign_holder.not_found" }] : [200, { nationalCode: "10380284790", legalIdentityInfo: { name: "نمونه" } }]));
    expect(await new JibitRegistry(j.http, products.ide).legalIdentity("10380284790")).not.toBeNull();
    expect(j.calls).toHaveLength(2);
    const none = jibit(() => [404, { code: "legal_identity_info.not_found" }]);
    expect(await new JibitRegistry(none.http, products.ide).legalIdentity("10380284790")).toBeNull();
  });

  it("an account whose owner is unknown goes to a person; an outage is not a mismatch", async () => {
    let a: Answer = [404, { code: "iban.owner_not_found" }];
    const j = jibit(() => a), r = new JibitRegistry(j.http, products.ide);
    expect(await r.matchIbanLegal(IB, "10380284790")).toBe(false);
    a = [503, { code: "providers.not_available" }];
    await expect(r.matchIbanLegal(IB, "10380284790")).rejects.toMatchObject({ status: 503, code: "providers.not_available" });
    // what reaches the logs has no national code or IBAN in it
    await expect(r.matchIbanLegal(IB, "10380284790")).rejects.not.toThrow(/10380284790|IR12/);
  });

  it("notices go as simple messages; a refusal inside a 200 is an error", async () => {
    let a: Answer = [200, { sms_orders: [{ message_id: "1", status: "PENDING" }] }];
    const j = jibit(() => a), s = new JibitSms(j.http, products.pulse, "1000", "otp");
    await s.sendText("09120000000", "سلام", "m1");
    expect(j.calls[0]).toMatchObject({ path: "/pulse/api/v1/message/sms/send", body: { receptor: "09120000000", message: "سلام", sender: "1000", client_message_id: "m1" } });
    a = [200, { sms_orders: [{ fail_reason: "BLACK_LIST" }] }];
    await expect(s.sendText("09120000000", "x", "m2")).rejects.toThrow(/BLACK_LIST/);
    a = [402, { fail_reason: "INSUFFICIENT_BALANCE" }];
    await expect(s.sendOtp("09120000000", "123456", "m3")).rejects.toMatchObject({ status: 402 });
  });
});

describe("Jibit settings", () => {
  it("refuses missing keys and unknown transfer reasons at start", () => {
    const base = loadConfig({ env: "test" });
    expect(() => loadConfig({ env: "test", providers: { ...base.providers, cobank: "jibit" } })).toThrow(/JIBIT_COBANK_API_KEY/);
    expect(() => loadConfig({ env: "test", withdrawals: { ...base.withdrawals, transferReason: "X" } })).toThrow(/WITHDRAWAL_TRANSFER_REASON/);
  });
});

describe("deposits known by the source account (collection account outside Parsian)", () => {
  let t: TestApp, co: Session, fin: Session;
  const V = "/api/v1";
  beforeAll(async () => {
    const c = loadConfig({ env: "test" }).collection;
    t = await makeApp({ collection: { ...c, match: "source_account" } });
    co = await staff(t, "09352290001", "compliance_officer");
    fin = await staff(t, "09352290002", "finance_officer");
  });
  afterAll(async () => t.close());
  const poll = () => t.http.post(`${V}/admin/deposits/poll`).set(fin.auth).expect(200);
  const available = async (o: any) => (await t.http.get(`${V}/balances`).set(o.admin.auth).set(o.org).expect(200)).body.available;

  it("credits the account's company, holds the rest, and staff choose the company", async () => {
    const a = await approvedOrg(t, 41, { compliance: co }), b = await approvedOrg(t, 42, { compliance: co });
    const acc = await verifiedAccount(t, a.admin, a.orgId, a.nationalId, "0170000000000000000041");
    const ins = (await t.http.get(`${V}/deposit-instructions`).set(a.admin.auth).set(a.org).expect(200)).body;
    expect(ins.payment_id).toBeNull();
    expect(ins.notes_fa.join()).toContain("شناسه‌ی پرداخت لازم نیست");
    expect(t.cobank.payIds.size).toBe(0);

    const ok = t.cobank.deposit({ payId: null, amount: 7_000_000n, sourceIban: acc.iban });
    const kyt = t.cobank.deposit({ payId: null, amount: 1_000_000n, sourceIban: acc.iban, kyt: "NOT_MATCH" });
    const unknown = t.cobank.deposit({ payId: null, amount: 3_000_000n, sourceIban: iban("0170000000000000000049") });
    await poll(); await poll();
    expect([ok, kyt, unknown].map((r) => t.cobank.state(r))).toEqual(["VERIFIED", "TO_BE_DECIDED", "TO_BE_DECIDED"]);
    expect(await available(a)).toBe("7000000");
    expect(await available(b)).toBe("0"); // nobody else sees or gets it

    const line = (await t.http.get(`${V}/admin/deposits/lines?status=suspense`).set(co.auth).expect(200)).body.find((x: any) => x.jibit_reference_number === unknown);
    expect(line).toMatchObject({ org_id: null, decision_reason: "unknown_source_account" });
    expect((await t.http.get(`${V}/admin/deposits/companies`).set(a.admin.auth)).status).toBe(403);
    const list = (await t.http.get(`${V}/admin/deposits/companies`).set(co.auth).expect(200)).body;
    expect(list.map((x: any) => x.id)).toEqual(expect.arrayContaining([a.orgId, b.orgId]));
    const put = (body: any) => t.http.post(`${V}/admin/deposits/lines/${line.id}/resolve`).set(co.auth).send({ action: "credit", reason: "نامه‌ی شرکت", ...body });
    expect((await put({})).body.error.code).toBe("ORG_REQUIRED");
    expect((await put({ org_id: b.orgId })).status).toBe(200);
    expect(await available(b)).toBe("3000000");
    expect((await t.http.get(`${V}/admin/ledger/trial-balance`).set(fin.auth).expect(200)).body.balanced).toBe(true);
  });

  it("a Jibit outage gives a clear message, not an internal error", async () => {
    const a = await approvedOrg(t, 43, { compliance: co });
    const acc = await verifiedAccount(t, a.admin, a.orgId, a.nationalId, "0170000000000000000043");
    const ref = t.cobank.deposit({ payId: null, amount: 1n, sourceIban: acc.iban, kyt: "NONE" });
    await poll();
    const line = (await t.http.get(`${V}/admin/deposits/lines?status=suspense`).set(co.auth)).body.find((x: any) => x.jibit_reference_number === ref);
    vi.spyOn(t.cobank, "verify").mockRejectedValueOnce(new JibitError(503, "providers.not_available", "x"));
    const r = await t.http.post(`${V}/admin/deposits/lines/${line.id}/resolve`).set(co.auth).send({ action: "credit", reason: "تأیید شد" });
    expect([r.status, r.body.error.code]).toEqual([503, "BANK_SERVICE_UNAVAILABLE"]);
  });
});
